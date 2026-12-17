import { GoogleGenAI, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken } from '@/lib/auth-backend';
import { extractAuthTokenFromRequest } from '@/lib/auth-cookie';

interface GenerateRequestBody {
  subject?: string;
  topic?: string;
  difficulty?: string;
  count?: number;
  questionType?: string;
  language?: string;
  instructions?: string;
}

async function generateViaOpenRouter(prompt: string): Promise<unknown[] | null> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;

  const model = 'google/gemma-4-31b-it:free';
  const combinedPrompt = [
    'You are an experienced university professor. Return ONLY a valid JSON array of question objects, each with exact fields: text (string), options (string[]), correctIndex (number), explanation (string), marks (number). Do not include markdown fences or any extra commentary.',
    '',
    prompt,
  ].join('\n');

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: combinedPrompt }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenRouter request failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const payload = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const raw = (payload.choices?.[0]?.message?.content ?? '[]').trim();
  const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  const startIdx = stripped.indexOf('[');
  const endIdx = stripped.lastIndexOf(']');
  const jsonSlice =
    startIdx !== -1 && endIdx > startIdx ? stripped.slice(startIdx, endIdx + 1) : stripped;
  const parsed = JSON.parse(jsonSlice);
  return Array.isArray(parsed) ? parsed : null;
}

export async function POST(req: NextRequest) {
  try {
    const token = extractAuthTokenFromRequest(req);
    const actor = verifySessionToken(token);
    if (!actor) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (actor.role !== 'teacher' && actor.role !== 'admin') {
      return NextResponse.json(
        { error: 'Faculty or administrator access required.' },
        { status: 403 }
      );
    }

    const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
    const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());

    if (!hasOpenRouter && !hasGemini) {
      return NextResponse.json(
        {
          error:
            'AI API key is not configured. Add OPENROUTER_API_KEY or GEMINI_API_KEY in Settings > Secrets to generate questions.',
        },
        { status: 500 }
      );
    }

    const body = (await req.json()) as GenerateRequestBody;
    const subject = (body.subject ?? 'Database Management Systems').trim();
    const topic = (body.topic ?? 'B+ Trees & Query Indexing').trim();
    const difficulty = (body.difficulty ?? 'Medium').trim();
    const count = Math.min(Math.max(Number(body.count ?? 2), 1), 10);
    const questionType = (body.questionType ?? 'Single MCQ').trim();
    const language = (body.language ?? 'English').trim();
    const instructions = (body.instructions ?? '').trim();

    const prompt = [
      `Generate exactly ${count} university-level academic examination question(s).`,
      `Subject: ${subject}`,
      `Topic: ${topic}`,
      `Difficulty: ${difficulty}`,
      `Question Type: ${questionType}`,
      `Language: ${language}`,
      instructions ? `Faculty Instructions: ${instructions}` : '',
      questionType === 'True / False'
        ? 'Provide exactly 2 options: ["True", "False"].'
        : questionType === 'Short Answer'
        ? 'Provide 1 concise model answer in options[0] and set correctIndex to 0.'
        : 'Provide exactly 4 distinct, plausible answer options with exactly 1 unambiguously correct answer.',
    ]
      .filter(Boolean)
      .join('\n');

    if (hasOpenRouter) {
      const openRouterQuestions = await generateViaOpenRouter(prompt);
      if (!openRouterQuestions) {
        return NextResponse.json(
          { error: 'Unexpected OpenRouter response format. Please retry.' },
          { status: 502 }
        );
      }
      return NextResponse.json({ questions: openRouterQuestions, provider: 'openrouter' });
    }

    if (hasGemini) {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are an experienced university professor and assessment designer. Generate clear, academically rigorous examination questions with unambiguous answer keys and concise explanations.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                text: {
                  type: Type.STRING,
                  description: 'The complete examination question stem.',
                },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description:
                    'Answer choices (4 options for MCQ, 2 for True/False, 1 key for Short Answer).',
                },
                correctIndex: {
                  type: Type.INTEGER,
                  description: 'Zero-based index of the correct option in the options array.',
                },
                explanation: {
                  type: Type.STRING,
                  description: 'Brief academic explanation of why the correct option is right.',
                },
                marks: {
                  type: Type.INTEGER,
                  description: 'Recommended mark weight (e.g., 2 or 3).',
                },
              },
              required: ['text', 'options', 'correctIndex', 'explanation', 'marks'],
            },
          },
        },
      });

      const rawText = (response.text ?? '[]').trim();
      const parsed = JSON.parse(rawText);

      if (!Array.isArray(parsed)) {
        return NextResponse.json(
          { error: 'Unexpected model response format. Please retry.' },
          { status: 502 }
        );
      }

      return NextResponse.json({ questions: parsed, provider: 'gemini' });
    }

    const fallbackQuestions = await generateViaOpenRouter(prompt);
    return NextResponse.json({ questions: fallbackQuestions ?? [], provider: 'openrouter' });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Failed to generate questions via AI service.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

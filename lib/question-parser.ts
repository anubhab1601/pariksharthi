import { DifficultyLevel } from './types';

export interface OrganisedQuestionDraft {
  id: string;
  selected: boolean;
  text: string;
  options: string[];
  correctIndex: number;
  marks: number;
  timeLimitSeconds?: number;
  difficulty: DifficultyLevel;
  subject: string;
  subjectCode: string;
  topic: string;
  explanation: string;
  needsAttention?: boolean;
  attentionReason?: string;
}

export interface PromptGeneratorOptions {
  subject: string;
  topic: string;
  count: number;
  difficulty: DifficultyLevel | 'Mixed';
  extraInstructions?: string;
}

export const SAMPLE_PASTED_QUESTIONS = `ques1: Which layer of the OSI model is responsible for logical addressing (IP) and packet routing across networks?
options:
a) Data Link Layer
b) Network Layer
c) Transport Layer
d) Session Layer
correct option : b

ques2: What is the primary purpose of TCP slow start during congestion control?
options:
a) Saturate available link bandwidth immediately
b) Disable packet acknowledgments for speed
c) Probe network capacity gradually each RTT
d) Encrypt segment headers before delivery
correct option : c

ques3: Which DNS record type maps a human-readable domain name directly to an IPv4 address?
options:
a) MX Record
b) CNAME Record
c) PTR Record
d) A Record
correct option : d`;

export function buildChatGptPrompt({
  subject,
  topic,
  count,
  difficulty,
  extraInstructions,
}: PromptGeneratorOptions): string {
  const cleanSubject = subject.trim() || 'the uploaded syllabus';
  const cleanTopic = topic.trim();
  const safeCount = Math.min(Math.max(Math.round(count) || 10, 1), 100);

  return [
    `Read the attached PDF / study material carefully and generate exactly ${safeCount} Multiple Choice Questions (MCQs) on "${cleanSubject}"${cleanTopic ? ` (Topic: ${cleanTopic})` : ''} at ${difficulty} difficulty.`,
    extraInstructions?.trim() ? `Focus: ${extraInstructions.trim()}` : '',
    '',
    'STRICT OUTPUT RULES (FOLLOW EXACTLY):',
    '1. Put the ENTIRE response inside ONE single plain-text code box (```text ... ```) for easy one-click copy-paste.',
    '2. Inside that single box, use plain text ONLY — start immediately with "ques1:". Do NOT add any greeting, intro sentence, outro sentence, summary, headings, or horizontal lines inside or outside the box.',
    '3. Do NOT use markdown bolding (**text**), italics, asterisks, or bullet symbols anywhere inside the text.',
    '4. EQUAL OPTION LENGTH RULE (CRITICAL): Keep all four options (a, b, c, d) nearly identical in length, word count, and level of detail. NEVER make the correct answer noticeably longer, more specific, or more detailed than the other three options so students cannot guess the correct answer by length.',
    '5. Replace option placeholders with actual answer text. Never reveal or mark the correct answer inside the question or option lines — put it ONLY on the "correct option :" line.',
    '',
    'EXACT FORMAT INSIDE THE SINGLE BOX:',
    'ques1: Question text here?',
    'options:',
    'a) Concise option A text',
    'b) Concise option B text',
    'c) Concise option C text',
    'd) Concise option D text',
    'correct option : b',
    '',
    'ques2: Second question text here?',
    'options:',
    'a) Concise option A text',
    'b) Concise option B text',
    'c) Concise option C text',
    'd) Concise option D text',
    'correct option : a',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

function stripMarkdownNoise(raw: string): string {
  return raw
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/^#{1,6}\s+/, '')
    .trim();
}

function isConversationalFiller(line: string): boolean {
  const lower = line.toLowerCase().trim();
  if (!lower) return true;
  if (/^[-_*=]{3,}$/.test(lower)) return true;
  if (
    /^(?:sure|certainly|here\s+(?:are|is)|below\s+(?:are|is)|of\s+course|great|okay|ok|alright|note:|please\s+note|let\s+me\s+know|hope\s+this\s+helps|feel\s+free|if\s+you(?:'d|\s+would|\s+want|\s+need)|would\s+you\s+like|i\s+have\s+(?:generated|created|prepared))\b/i.test(
      lower
    )
  ) {
    return true;
  }
  return false;
}

function cleanOptionText(raw: string): string {
  return stripMarkdownNoise(raw)
    .replace(/\s*\((?:correct|answer|right)\)\s*$/i, '')
    .replace(/\s*\[(?:correct|answer|right)\]\s*$/i, '')
    .replace(/\s*[✓✔]\s*$/, '')
    .trim();
}

function resolveCorrectIndex(
  rawAnswer: string,
  options: string[]
): { index: number; matched: boolean } {
  const cleaned = stripMarkdownNoise(rawAnswer)
    .replace(/^option\s+/i, '')
    .trim();

  // Match letter like "b", "B)", "(c)", "b. something", "d - something"
  const letterMatch = cleaned.match(/^\(?([a-fA-F])\)?(?:[.):\-\s]|$)/);
  if (letterMatch) {
    const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < Math.max(options.length, 6)) {
      return {
        index: Math.min(idx, Math.max(0, options.length - 1)),
        matched: idx < options.length,
      };
    }
  }

  // Match 1-based number like "2"
  const numMatch = cleaned.match(/^([1-6])(?:[.):\-\s]|$)/);
  if (numMatch) {
    const idx = Number(numMatch[1]) - 1;
    if (idx >= 0 && idx < options.length) {
      return { index: idx, matched: true };
    }
  }

  // Fallback: match by option text content
  const normalizedTarget = cleanOptionText(cleaned).toLowerCase();
  if (normalizedTarget) {
    const textMatch = options.findIndex((o) => o.toLowerCase() === normalizedTarget);
    if (textMatch !== -1) {
      return { index: textMatch, matched: true };
    }
  }

  return { index: 0, matched: false };
}

export interface ParseResult {
  questions: OrganisedQuestionDraft[];
  warnings: string[];
}

export function parsePastedQuestions(
  rawText: string,
  defaults: {
    subject: string;
    subjectCode: string;
    topic: string;
    difficulty: DifficultyLevel;
    defaultMarks?: number;
  }
): ParseResult {
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/^\s*```[\w-]*\s*$/gm, '')
    .trim();

  if (!normalized) {
    return {
      questions: [],
      warnings: ['Paste the ChatGPT response text first before clicking Organise.'],
    };
  }

  const lines = normalized.split('\n');
  const warnings: string[] = [];
  const parsed: OrganisedQuestionDraft[] = [];

  interface WorkingBlock {
    textLines: string[];
    options: string[];
    rawAnswer: string | null;
    marks?: number;
    explanation?: string;
    inOptions: boolean;
  }

  let current = null as WorkingBlock | null;

  const finalizeBlock = (block: WorkingBlock | null) => {
    if (!block) return;
    const stem = stripMarkdownNoise(block.textLines.join(' '));
    const cleanedOptions = block.options.map(cleanOptionText).filter(Boolean);

    // Discard stray intro/outro blocks with no options and no answer key
    if (!stem && cleanedOptions.length === 0) {
      return;
    }
    if (cleanedOptions.length === 0 && !block.rawAnswer) {
      return;
    }

    const finalOptions =
      cleanedOptions.length >= 2
        ? cleanedOptions
        : [
            ...cleanedOptions,
            ...Array.from(
              { length: Math.max(0, 4 - cleanedOptions.length) },
              (_, i) => `Option ${String.fromCharCode(65 + cleanedOptions.length + i)}`
            ),
          ];

    const answerRes = block.rawAnswer
      ? resolveCorrectIndex(block.rawAnswer, finalOptions)
      : { index: 0, matched: false };

    let needsAttention = false;
    let attentionReason: string | undefined;

    if (!stem) {
      needsAttention = true;
      attentionReason = 'Question text missing — enter the question stem.';
    } else if (cleanedOptions.length < 2) {
      needsAttention = true;
      attentionReason = 'Fewer than 2 options detected — verify choices.';
    } else if (!block.rawAnswer || !answerRes.matched) {
      needsAttention = true;
      attentionReason = 'Correct option was unclear — verify the selected answer key.';
    }

    parsed.push({
      id: `org-${Date.now()}-${parsed.length}-${Math.random().toString(36).slice(2, 6)}`,
      selected: true,
      text: stem || `Question ${parsed.length + 1}`,
      options: finalOptions,
      correctIndex: answerRes.index,
      marks: block.marks && block.marks > 0 ? block.marks : defaults.defaultMarks ?? 2,
      difficulty: defaults.difficulty,
      subject: defaults.subject,
      subjectCode: defaults.subjectCode,
      topic: defaults.topic || 'Examination MCQ',
      explanation: block.explanation ?? '',
      needsAttention,
      attentionReason,
    });
  };

  for (const rawLine of lines) {
    const line = stripMarkdownNoise(rawLine);
    if (!line) continue;

    // Skip markdown dividers and obvious ChatGPT intro/outro chatter
    if (/^[-_*=]{3,}$/.test(line)) continue;
    if ((!current || current.rawAnswer !== null) && isConversationalFiller(line)) {
      continue;
    }

    // 1. Check question start: "ques1: ...", "Question 1: ...", "Q1. ...", or "1. ..." outside options
    const quesHeaderMatch = line.match(
      /^(?:ques(?:tion)?\s*\d+|q\s*\d+)\s*[:.)\-]\s*(.*)$/i
    );
    const isInOptions = current !== null && current.inOptions;
    const numberedQuesMatch: RegExpMatchArray | null = !isInOptions
      ? line.match(/^(\d{1,3})\s*[.)]\s+(.+)$/)
      : null;

    if (quesHeaderMatch || numberedQuesMatch) {
      finalizeBlock(current);
      const firstText = stripMarkdownNoise(
        quesHeaderMatch ? quesHeaderMatch[1] : numberedQuesMatch?.[2] ?? ''
      );
      current = {
        textLines: firstText ? [firstText] : [],
        options: [],
        rawAnswer: null,
        inOptions: false,
      };
      continue;
    }

    // 2. Check "options:" header
    if (/^options?\s*:?\s*$/i.test(line)) {
      if (current) {
        current.inOptions = true;
      }
      continue;
    }

    // 3. Check "correct option : b" / "correct answer: ..." / "answer: ..."
    const answerMatch = line.match(
      /^(?:correct\s*(?:option|answer|ans)|answer|ans|correct)\s*[:=\-]\s*(.+)$/i
    );
    if (answerMatch && current) {
      current.rawAnswer = stripMarkdownNoise(answerMatch[1]);
      current.inOptions = false;
      continue;
    }

    // 4. Optional marks or explanation lines
    const marksMatch = line.match(/^marks\s*[:=\-]\s*(\d+)/i);
    if (marksMatch && current) {
      current.marks = Number(marksMatch[1]) || undefined;
      continue;
    }

    const explanationMatch = line.match(/^explanation\s*[:=\-]\s*(.+)$/i);
    if (explanationMatch && current) {
      current.explanation = stripMarkdownNoise(explanationMatch[1]);
      continue;
    }

    // 5. Check labeled option: "a) text", "a. text", "(a) text", "A: text", "- a) text"
    const labeledOptionMatch = line.match(
      /^(?:[-*•]\s*)?\(?([a-fA-F])\)?[.):\-]\s+(.+)$/
    );
    if (labeledOptionMatch && current && current.rawAnswer === null) {
      current.inOptions = true;
      current.options.push(cleanOptionText(labeledOptionMatch[2]));
      continue;
    }

    // 6. If inside "options:" block and not yet 6 options, treat plain line as an option
    if (current && current.inOptions && current.rawAnswer === null && current.options.length < 6) {
      if (!isConversationalFiller(line)) {
        current.options.push(cleanOptionText(line.replace(/^[-*•]\s*/, '')));
      }
      continue;
    }

    // 7. Append multi-line stem text ONLY inside an active question before options/answer
    if (current && !current.inOptions && current.rawAnswer === null) {
      current.textLines.push(line);
    }
  }

  finalizeBlock(current);

  if (parsed.length === 0) {
    warnings.push(
      'No questions detected. Ensure each block starts with "ques1:", lists options under "options:", and ends with "correct option : <letter>".'
    );
  } else {
    const flagged = parsed.filter((q) => q.needsAttention).length;
    if (flagged > 0) {
      warnings.push(
        `${flagged} question(s) need quick verification below.`
      );
    }
  }

  return { questions: parsed, warnings };
}

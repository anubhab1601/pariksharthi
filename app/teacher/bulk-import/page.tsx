'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Download, Upload, CheckCircle2, AlertTriangle } from 'lucide-react';
import { usePariksharthi } from '@/lib/pariksharthi-store';
import { Question } from '@/lib/types';

interface ImportRow {
  rowNum: number;
  questionText: string;
  type: 'Single MCQ' | 'True / False';
  options: string[];
  correctKey: string;
  valid: boolean;
  errorMsg?: string;
}

const SAMPLE_ROWS: ImportRow[] = [
  {
    rowNum: 1,
    questionText: 'Which normal form removes transitive dependencies?',
    type: 'Single MCQ',
    options: ['1NF', '3NF', '2NF', 'UNF'],
    correctKey: 'Option B',
    valid: true,
  },
  {
    rowNum: 2,
    questionText: 'Which SQL clause filters grouped aggregate rows?',
    type: 'Single MCQ',
    options: ['HAVING', 'WHERE', 'ORDER BY', 'DISTINCT'],
    correctKey: 'Option A',
    valid: true,
  },
  {
    rowNum: 14,
    questionText: 'What is the ACID property that ensures committed transactions survive crashes?',
    type: 'Single MCQ',
    options: ['Atomicity', 'Consistency', 'Isolation', 'Durability'],
    correctKey: '',
    valid: false,
    errorMsg: 'Missing correct answer key',
  },
];

export default function BulkQuestionImportPage() {
  const router = useRouter();
  const { addQuestionsBulk } = usePariksharthi();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState('dbms_unit2_questions.csv');
  const [rows, setRows] = useState<ImportRow[]>(SAMPLE_ROWS);
  const [importedMsg, setImportedMsg] = useState<string | null>(null);

  const validRows = rows.filter((r) => r.valid);
  const errorRows = rows.filter((r) => !r.valid);

  const handleDownloadTemplate = () => {
    const csv = [
      'question_text,type,option_a,option_b,option_c,option_d,correct_option',
      '"Which normal form removes transitive dependencies?",Single MCQ,"1NF","3NF","2NF","UNF",B',
      '"Every relation in BCNF is also in 3NF.",True / False,"True","False","","",A',
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pariksharthi_question_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const parseCsvFile = async (file: File) => {
    setFileName(file.name);
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return;

    const parsed: ImportRow[] = lines.slice(1).map((line, i) => {
      const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
      const qText = cols[0] ?? '';
      const qType = cols[1] === 'True / False' ? 'True / False' : 'Single MCQ';
      const opts = [cols[2] ?? '', cols[3] ?? '', cols[4] ?? '', cols[5] ?? ''].filter(Boolean);
      const key = (cols[6] ?? '').toUpperCase();
      const validKey = ['A', 'B', 'C', 'D'].includes(key) && qText.length > 5 && opts.length >= 2;
      return {
        rowNum: i + 1,
        questionText: qText || 'Empty question text',
        type: qType,
        options: opts.length ? opts : ['Option A', 'Option B'],
        correctKey: validKey ? `Option ${key}` : '',
        valid: validKey,
        errorMsg: validKey ? undefined : 'Missing correct answer key',
      };
    });

    if (parsed.length > 0) {
      setRows(parsed);
    }
  };

  const fixRowKey = (rowNum: number, optionLetter: string) => {
    setRows((prev) =>
      prev.map((r) =>
        r.rowNum === rowNum
          ? {
              ...r,
              correctKey: `Option ${optionLetter}`,
              valid: true,
              errorMsg: undefined,
            }
          : r
      )
    );
  };

  const handleImportValid = () => {
    const mapped: Question[] = validRows.map((r, idx) => {
      const letter = r.correctKey.replace('Option ', '').trim();
      const correctIdx = Math.max(0, ['A', 'B', 'C', 'D'].indexOf(letter));
      return {
        id: `q-imp-${Date.now()}-${idx}`,
        type: r.type,
        difficulty: 'Medium',
        subject: 'Database Management Systems',
        subjectCode: 'CS-304',
        topic: 'Bulk Import',
        marks: 2,
        text: r.questionText,
        options: r.options,
        correctIndices: [correctIdx],
      };
    });

    addQuestionsBulk(mapped);
    setImportedMsg(`Imported ${mapped.length} valid questions into Question Bank.`);
    window.setTimeout(() => {
      router.push('/teacher/question-bank');
    }, 700);
  };

  return (
    <main className="flex-1 p-6 lg:p-8 max-w-5xl w-full mx-auto flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-3xl font-bold text-on-surface">
            Bulk Question Import
          </h1>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Upload CSV or Excel (.xlsx) files and validate rows before importing to your Question
            Bank.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low self-start sm:self-auto whitespace-nowrap"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          <span>Download Sample Template</span>
        </button>
      </header>

      {importedMsg && (
        <div
          role="status"
          className="px-4 py-3 rounded border border-success/25 bg-success-container text-on-success-container text-sm font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{importedMsg}</span>
        </div>
      )}

      {/* Drag and Drop Upload Area */}
      <section
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) parseCsvFile(f);
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
        }}
        className="bg-surface-container-lowest border-2 border-dashed border-outline-variant hover:border-primary rounded-md p-8 flex flex-col items-center text-center gap-3 cursor-pointer transition-colors"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.txt"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) parseCsvFile(f);
          }}
        />
        <span className="w-12 h-12 rounded-full bg-primary-container text-on-primary-container inline-flex items-center justify-center">
          <Upload className="w-6 h-6" aria-hidden="true" />
        </span>
        <div>
          <p className="font-title text-base font-semibold text-on-surface">
            Drop your CSV file here, or click to browse
          </p>
          <p className="font-body text-xs text-on-surface-variant mt-1">
            Supported format: .csv (up to 500 questions per upload)
          </p>
        </div>
        <p className="font-mono text-xs text-primary bg-primary-container/30 px-3 py-1 rounded mt-1">
          Loaded: {fileName} ({rows.length} rows)
        </p>
      </section>

      {/* Column Mapping & Validation Summary */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-title text-base font-semibold text-on-surface">
            Column Mapping &amp; Validation
          </h2>
          <div className="flex items-center gap-3 text-xs font-medium">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-success-container text-on-success-container tabular-nums">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {validRows.length} Valid Rows
            </span>
            {errorRows.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-error-container text-on-error-container tabular-nums">
                <AlertTriangle className="w-3.5 h-3.5" />
                {errorRows.length} Validation Error
              </span>
            )}
          </div>
        </div>

        <div className="overflow-x-auto border border-outline-variant rounded">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th className="px-4 py-2.5 font-label text-xs font-medium text-on-surface-variant">
                  Row
                </th>
                <th className="px-4 py-2.5 font-label text-xs font-medium text-on-surface-variant">
                  Question Text
                </th>
                <th className="px-4 py-2.5 font-label text-xs font-medium text-on-surface-variant">
                  Type
                </th>
                <th className="px-4 py-2.5 font-label text-xs font-medium text-on-surface-variant">
                  Correct Key
                </th>
                <th className="px-4 py-2.5 font-label text-xs font-medium text-on-surface-variant">
                  Validation
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {rows.map((row) => (
                <tr key={row.rowNum} className={row.valid ? '' : 'bg-error-container/20'}>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums">{row.rowNum}</td>
                  <td className="px-4 py-3 font-body text-xs text-on-surface">
                    {row.questionText}
                  </td>
                  <td className="px-4 py-3 font-body text-xs text-on-surface-variant whitespace-nowrap">
                    {row.type}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                    {row.valid ? (
                      row.correctKey
                    ) : (
                      <select
                        aria-label={`Select correct option for row ${row.rowNum}`}
                        defaultValue=""
                        onChange={(e) => {
                          if (e.target.value) fixRowKey(row.rowNum, e.target.value);
                        }}
                        className="px-2 py-1 rounded border border-error text-xs text-error bg-surface-container-lowest"
                      >
                        <option value="">Missing — Pick Key</option>
                        <option value="A">Option A</option>
                        <option value="B">Option B</option>
                        <option value="C">Option C</option>
                        <option value="D">Option D</option>
                      </select>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {row.valid ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium">
                        Ready
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-error-container text-on-error-container font-label text-xs font-medium">
                        {row.errorMsg}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="pt-2 flex items-center justify-end gap-3">
          <Link
            href="/teacher/question-bank"
            className="px-4 py-2.5 rounded bg-surface-container-lowest border border-outline-variant font-label text-sm font-medium text-on-surface hover:bg-surface-container-low"
          >
            Cancel
          </Link>
          <button
            type="button"
            disabled={validRows.length === 0}
            onClick={handleImportValid}
            className="px-5 py-2.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:opacity-95 disabled:opacity-50"
          >
            Import {validRows.length} Valid Questions
          </button>
        </div>
      </section>
    </main>
  );
}

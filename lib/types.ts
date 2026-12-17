export type ExamStatus = 'Live' | 'Scheduled' | 'Draft' | 'Completed';

export type QuestionType =
  | 'Single MCQ'
  | 'Multiple Select'
  | 'True / False'
  | 'Short Answer'
  | 'Descriptive';

export type DifficultyLevel = 'Easy' | 'Medium' | 'Hard';

export interface Question {
  id: string;
  type: QuestionType;
  difficulty: DifficultyLevel;
  subject: string;
  subjectCode: string;
  topic: string;
  examId?: string;
  examTitle?: string;
  marks: number;
  timeLimitSeconds?: number;
  text: string;
  options?: string[];
  correctIndices?: number[];
  correctAnswerText?: string;
  explanation?: string;
  rubric?: string;
}

export interface Examination {
  id: string;
  slug: string;
  title: string;
  subject: string;
  subjectCode: string;
  courseClass: string;
  dateLabel: string;
  isoDate: string;
  timeLabel: string;
  durationMinutes: number;
  totalMarks: number;
  passingMarks: number;
  enrolledCount: number;
  status: ExamStatus;
  description: string;
  randomizeQuestions: boolean;
  randomizeOptions: boolean;
  oneQuestionAtATime?: boolean;
  disableBackwardNavigation?: boolean;
  autoAdvanceOnQuestionTimeout?: boolean;
  activeSessionId?: string;
  showExplanationsToStudents?: boolean;
  negativeMarking: boolean;
  negativeMarksValue: number;
  maxTabWarnings: number;
  autoSubmitOnTimeout: boolean;
  requireFullscreen?: boolean;
  detectOverlayBlur?: boolean;
  blockCopySelection?: boolean;
  showStudentWatermark?: boolean;
  autoSubmitOnMaxWarnings?: boolean;
  autoReleaseResultsOnEnd?: boolean;
  resultsPublished: boolean;
  questionIds: string[];
  rules: string[];
}

export type ClassroomSessionStatus = 'Waiting for Students' | 'Live' | 'Closed';

export interface PublicClassroomSession {
  id: string;
  examId: string;
  examTitle: string;
  subject: string;
  subjectCode: string;
  courseClass: string;
  teacherName: string;
  teacherEmail?: string;
  durationMinutes: number;
  totalMarks: number;
  passingMarks: number;
  questionCount: number;
  status: ClassroomSessionStatus;
  createdAt: number;
  serverNow?: number;
  liveStartedAt?: number | null;
  durationEndAt: number | null;
  joinedCount: number;
  waitingCount?: number;
  inProgressCount: number;
  flaggedCount: number;
  submittedCount: number;
  disconnectedCount: number;
  negativeMarking: boolean;
  negativeMarksValue: number;
  oneQuestionAtATime: boolean;
  disableBackwardNavigation: boolean;
  autoAdvanceOnQuestionTimeout: boolean;
  autoReleaseResultsOnEnd: boolean;
  resultsPublished: boolean;
}

export interface PublicAttemptQuestion {
  id: string;
  orderNumber: number;
  type: QuestionType;
  topic: string;
  marks: number;
  timeLimitSeconds: number;
  text: string;
  options: string[];
}

export interface PublicStudentAttempt {
  id: string;
  sessionId: string;
  examId: string;
  examTitle: string;
  subjectCode: string;
  studentId: string;
  studentName: string;
  rollNo: string;
  status: 'waiting' | 'in_progress' | 'submitted';
  sessionStatus?: ClassroomSessionStatus;
  currentQuestionIndex: number;
  totalQuestions: number;
  totalMarks: number;
  negativeMarking: boolean;
  negativeMarksValue: number;
  oneQuestionAtATime: boolean;
  disableBackwardNavigation: boolean;
  autoAdvanceOnQuestionTimeout: boolean;
  startedAt: number;
  examDeadline: number;
  questionStartedAt: number;
  questionDeadline: number;
  serverNow: number;
  examSecondsLeft: number;
  questionSecondsLeft: number;
  lockedQuestionIndices: number[];
  answeredQuestionIndices: number[];
  currentSelectedIndices: number[];
  currentQuestion: PublicAttemptQuestion | null;
  violationsCount: number;
  maxTabWarnings: number;
  requireFullscreen: boolean;
  detectOverlayBlur: boolean;
  blockCopySelection: boolean;
  showStudentWatermark: boolean;
  autoSubmitOnMaxWarnings: boolean;
  autoSubmittedReason?: string;
  lastTeacherWarning?: string;
  receipt?: ExamSubmissionReceipt;
}

export interface StudentRecord {
  id: string;
  name: string;
  rollNo: string;
  className: string;
  examsTaken: number;
  avgScore: number;
}

export type LiveStudentStatus =
  | 'Waiting'
  | 'In Progress'
  | 'Submitted'
  | 'Requires Attention'
  | 'Disconnected'
  | 'Not Started';

export type AntiCheatViolationType =
  | 'fullscreen_exit'
  | 'overlay_blur'
  | 'tab_switch'
  | 'split_screen'
  | 'copy_attempt';

export interface IntegrityEvent {
  id: string;
  type?: AntiCheatViolationType;
  title: string;
  detail: string;
  timeLabel: string;
  acknowledged?: boolean;
}

export interface LiveSessionStudent {
  studentId: string;
  attemptId?: string;
  name: string;
  rollNo: string;
  status: LiveStudentStatus;
  lastActivity: string;
  answeredCount: number;
  totalQuestions: number;
  violationsCount: number;
  maxTabWarnings?: number;
  events: IntegrityEvent[];
  lastReminderSent?: string;
}

export interface QuestionAnswerReview {
  questionId: string;
  questionNumber: number;
  type: QuestionType;
  prompt: string;
  studentAnswer: string;
  correctAnswer?: string;
  explanation?: string;
  isCorrect: boolean | null;
  marksAwarded: number;
  maxMarks: number;
}

export interface StudentExamResult {
  id: string;
  examId: string;
  examTitle?: string;
  subject?: string;
  subjectCode?: string;
  courseClass?: string;
  sessionId?: string;
  resultsPublished?: boolean;
  reviewerName?: string;
  studentId: string;
  studentName: string;
  rollNo: string;
  obtainedMarks: number;
  totalMarks: number;
  percentage: number;
  passed: boolean;
  submissionTime: string;
  receiptId: string;
  teacherFeedback: string;
  questionReviews: QuestionAnswerReview[];
}

export interface TeacherProfile {
  fullName: string;
  shortName: string;
  initials: string;
  designation: string;
  institution: string;
  department: string;
  defaultRandomizeQuestions: boolean;
  defaultAutoSubmit: boolean;
  emailSummaryOnComplete: boolean;
}

export interface ActivityFeedItem {
  id: string;
  kind: 'success' | 'warning' | 'primary';
  message: string;
  highlight: string;
  meta: string;
}

export interface AIDraftQuestion {
  id: string;
  status: 'Accepted' | 'Needs Review' | 'Rejected';
  selected: boolean;
  type: QuestionType;
  difficulty: DifficultyLevel;
  subject: string;
  topic: string;
  marks: number;
  text: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface StudentProfile {
  fullName: string;
  initials: string;
  rollNo: string;
  institution: string;
  courseDepartment: string;
  semester: string;
  email: string;
  notifyExamPublished: boolean;
  notifyReminders: boolean;
}

export interface StudentHistoryRecord {
  id: string;
  examId: string;
  title: string;
  subjectCode: string;
  attemptDate: string;
  submittedAtMs?: number;
  resultsPublished?: boolean;
  obtainedMarks: number;
  totalMarks: number;
  percentage: number;
  passed: boolean;
  resultId?: string;
}

export interface StudentAnswerReviewDetail {
  questionId: string;
  questionNumber: number;
  prompt: string;
  studentAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  marksAwarded: number;
  maxMarks: number;
  explanation?: string;
}

export interface StudentPublishedResultItem {
  id: string;
  examId: string;
  title: string;
  subjectCode: string;
  publishedDate: string;
  publishedAtMs?: number;
  obtainedMarks: number;
  totalMarks: number;
  percentage: number;
  passed: boolean;
  teacherFeedback: string;
  reviewerName: string;
  reviews: StudentAnswerReviewDetail[];
}

export interface ExamSubmissionReceipt {
  receiptId: string;
  examTitle: string;
  subjectCode: string;
  submittedAt: string;
  candidateName: string;
  candidateRollNo: string;
  answeredCount: number;
  unansweredCount: number;
  markedCount: number;
  totalQuestions: number;
  score: number;
  totalMarks: number;
}

export type AdminUserRole = 'Teacher' | 'Student' | 'Administrator';
export type AdminUserStatus = 'Active' | 'Inactive';

export interface AdminManagedUser {
  id: string;
  name: string;
  email: string;
  role: AdminUserRole;
  department: string;
  status: AdminUserStatus;
}

export interface InstitutionRecord {
  id: string;
  name: string;
  code: string;
  departments: number;
  courses: number;
  teachers: number;
  students: number;
  classes: number;
  status: 'Active' | 'Suspended';
}

export interface PlatformSettings {
  requireInstitutionalDomain: boolean;
  enforceSessionTimeout: boolean;
  enableAiAssistantForFaculty: boolean;
}

export interface AdminActivityItem {
  id: string;
  title: string;
  highlight?: string;
  meta: string;
}



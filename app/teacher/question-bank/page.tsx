import { redirect } from 'next/navigation';

export default function QuestionBankRedirectPage() {
  redirect('/teacher/examinations/create');
}

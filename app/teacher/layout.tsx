import React from 'react';
import { TeacherShell } from '@/components/teacher-shell';

export default function TeacherLayout({ children }: { children: React.ReactNode }) {
  return <TeacherShell>{children}</TeacherShell>;
}

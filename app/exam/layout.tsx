import React from 'react';
import { RolePortalGuard } from '@/components/role-guard';

export default function ExamPortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <RolePortalGuard requiredRole="student" portalName="Student Examination Runner">
      {children}
    </RolePortalGuard>
  );
}

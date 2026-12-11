"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

// recharts is heavy: load it only when the reports view is opened, not with the whole admin page.
const ReportsDashboard = dynamic(
  () => import("./reports/reports-dashboard").then((m) => m.ReportsDashboard),
  {
    ssr: false,
    loading: () => (
      <div className="space-y-4 p-3 sm:p-6" aria-busy="true">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    ),
  }
);

interface ReportsModuleProps {
  onBack: () => void;
}

export default function ReportsModule({ onBack }: ReportsModuleProps) {
  return <ReportsDashboard onBack={onBack} />;
}

import { useState } from 'react';

import { ReportRow } from './FoundItemCard';
import { PrivateDriverClue } from './PrivateDriverClue';
import type { FoundReport } from './types';

export function DriverReportCard({ report }: { report: FoundReport }) {
  const [localUpdate, setLocalUpdate] = useState<{
    base: FoundReport;
    updated: FoundReport;
  } | null>(null);
  const effectiveReport =
    localUpdate && localUpdate.base === report ? localUpdate.updated : report;

  return (
    <ReportRow
      report={effectiveReport}
      detailsExtra={
        <PrivateDriverClue foundItemId={effectiveReport.found_item_id} />
      }
      onUpdated={(updated) => setLocalUpdate({ base: report, updated })}
    />
  );
}

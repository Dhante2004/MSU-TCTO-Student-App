import { formatPeso } from '../types/app';

interface OrgCollectionMetric {
  orgName: string;
  collectedCentavos: number;
  expectedCentavos: number;
  paidCount: number;
}

export function CollectionChart({ items }: { items: OrgCollectionMetric[] }) {
  const maxVal = Math.max(
    10000,
    ...items.map((i) => Math.max(i.collectedCentavos, i.expectedCentavos))
  );

  if (items.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
        No collection data recorded for the selected term yet.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {items.map((item) => {
        const collectedPct = Math.min(100, Math.round((item.collectedCentavos / maxVal) * 100));
        const targetPct = Math.min(100, Math.round((item.expectedCentavos / maxVal) * 100));
        return (
          <div key={item.orgName} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                {item.orgName}
              </span>
              <span className="font-mono-num text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0">
                {formatPeso(item.collectedCentavos)} · {item.paidCount} paid
              </span>
            </div>
            <div className="relative h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="absolute inset-y-0 left-0 bg-slate-300/60 dark:bg-slate-700/70 rounded-full"
                style={{ width: `${targetPct}%` }}
              />
              <div
                className="relative h-full bg-gradient-to-r from-[#03045E] to-[#61063B] rounded-full transition-transform duration-300"
                style={{ width: `${collectedPct}%` }}
              />
            </div>
          </div>
        );
      })}
      <div className="flex items-center gap-5 pt-2 text-xs text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#61063B]" />
          Confirmed Cash Collected
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-slate-300 dark:bg-slate-700" />
          Target Roster Assessment
        </span>
      </div>
    </div>
  );
}

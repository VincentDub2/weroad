import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TripResult } from "./current-search";
import { activityVerificationNotice } from "./activity-checks";

export function ActivityControls({ activities, remove, incomplete, hasMatches }: {
  activities?: string[];
  remove: (activity: string) => void;
  incomplete: boolean;
  hasMatches: boolean;
}) {
  if (!activities?.length) return null;

  return (
    <div className="space-y-2 py-2">
      <ul className="flex flex-wrap items-center gap-2" aria-label="Required activities">
        {activities.map(activity => (
          <li key={activity}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="cursor-pointer rounded-full"
              aria-label={`Remove required activity: ${activity}`}
              onClick={() => remove(activity)}
            >
              {activity} <X aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
      {incomplete && <p role="status" className="text-sm text-slate-700">{activityVerificationNotice(hasMatches)}</p>}
    </div>
  );
}

export function ActivityEvidence({ evidence }: { evidence?: TripResult["activityEvidence"] }) {
  if (!evidence?.length) return null;

  return (
    <details className="text-sm text-slate-700">
      <summary className="cursor-pointer">Required activity evidence</summary>
      <ul className="mt-2 space-y-2">
        {evidence.map(({ activity, source, text }) => (
          <li key={activity}><strong>{activity}</strong> · {source} · “{text}”</li>
        ))}
      </ul>
    </details>
  );
}

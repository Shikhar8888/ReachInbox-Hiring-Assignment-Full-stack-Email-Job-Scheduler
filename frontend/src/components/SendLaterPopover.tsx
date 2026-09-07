import { useState } from 'react';

interface Props {
  value: Date | null;
  onApply: (date: Date | null) => void;
  onClose: () => void;
}

function nextDayAt(hour: number, minute = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(hour, minute, 0, 0);
  return d;
}

function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const PRESETS: { label: string; date: Date }[] = [
  { label: 'Tomorrow', date: nextDayAt(9) },
  { label: 'Tomorrow, 10:00 AM', date: nextDayAt(10) },
  { label: 'Tomorrow, 11:00 AM', date: nextDayAt(11) },
  { label: 'Tomorrow, 3:00 PM', date: nextDayAt(15) },
];

export function SendLaterPopover({ value, onApply, onClose }: Props) {
  const [draft, setDraft] = useState<Date | null>(value);

  return (
    <div className="absolute right-0 top-full z-20 mt-2 w-72 rounded-xl border border-gray-200 bg-white p-4 text-left shadow-xl">
      <p className="mb-3 text-sm font-semibold text-gray-900">Send Later</p>

      <input
        type="datetime-local"
        value={draft ? toLocalInputValue(draft) : ''}
        onChange={(e) => setDraft(e.target.value ? new Date(e.target.value) : null)}
        className="mb-3 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
      />

      <div className="mb-4 space-y-1">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            onClick={() => setDraft(p.date)}
            className={`block w-full rounded-md px-2 py-1.5 text-left text-sm ${
              draft?.getTime() === p.date.getTime() ? 'bg-emerald-50 text-emerald-700' : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">
          Cancel
        </button>
        <button
          onClick={() => {
            onApply(draft);
            onClose();
          }}
          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
        >
          Done
        </button>
      </div>
    </div>
  );
}

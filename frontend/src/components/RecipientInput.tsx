import { useRef, useState, KeyboardEvent, ChangeEvent } from 'react';
import { Upload, X } from 'lucide-react';

interface Props {
  recipients: string[];
  onChange: (emails: string[]) => void;
  onUploadFile: (file: File) => void;
  uploading: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Matches the Figma "To" row: type-to-add chips for a handful of manual
 * recipients, or "Upload List" to bulk-parse a CSV/TXT lead list via the
 * backend and fold the results in as more chips (first 3 shown, "+N" for
 * the rest - see Compose screenshot with tame@/lame@/dame@/+4).
 */
export function RecipientInput({ recipients, onChange, onUploadFile, uploading }: Props) {
  const [draft, setDraft] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  function addFromDraft() {
    const candidate = draft.trim().replace(/,+$/, '');
    if (candidate && EMAIL_RE.test(candidate) && !recipients.includes(candidate)) {
      onChange([...recipients, candidate]);
    }
    setDraft('');
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addFromDraft();
    } else if (e.key === 'Backspace' && !draft && recipients.length > 0) {
      onChange(recipients.slice(0, -1));
    }
  }

  function removeAt(index: number) {
    onChange(recipients.filter((_, i) => i !== index));
  }

  const visible = recipients.slice(0, 3);
  const overflow = recipients.length - visible.length;

  return (
    <div className="flex items-center gap-2 border-b border-gray-100 py-3">
      <span className="w-16 shrink-0 text-sm text-gray-500">To</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {visible.map((email, i) => (
          <span
            key={email}
            className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700"
          >
            {email}
            <button onClick={() => removeAt(i)} aria-label={`Remove ${email}`}>
              <X size={12} />
            </button>
          </span>
        ))}
        {overflow > 0 && (
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-500">+{overflow}</span>
        )}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={addFromDraft}
          placeholder={recipients.length === 0 ? 'recipient@example.com' : 'Add another...'}
          className="min-w-[140px] flex-1 border-none bg-transparent py-0.5 text-sm text-gray-700 placeholder:text-gray-400 focus:outline-none"
        />
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,.txt"
        className="hidden"
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const f = e.target.files?.[0];
          if (f) onUploadFile(f);
          e.target.value = '';
        }}
      />
      <button
        onClick={() => fileRef.current?.click()}
        disabled={uploading}
        className="flex shrink-0 items-center gap-1 text-xs font-medium text-emerald-600 hover:text-emerald-700 disabled:opacity-50"
      >
        <Upload size={14} />
        {uploading ? 'Parsing...' : 'Upload List'}
      </button>
    </div>
  );
}

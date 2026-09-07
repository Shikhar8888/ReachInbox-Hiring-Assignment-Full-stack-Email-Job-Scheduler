import { useState, useRef, useEffect, ChangeEvent, FormEvent } from 'react';
import { ArrowLeft, Paperclip, Clock, X } from 'lucide-react';
import { Sender } from '../lib/types';
import { api } from '../lib/api';
import { RecipientInput } from './RecipientInput';
import { RichTextToolbar } from './RichTextToolbar';
import { SendLaterPopover } from './SendLaterPopover';

interface Attachment {
  id: string;
  file: File;
  previewUrl: string;
}

interface Props {
  onBack: () => void;
  onScheduled: () => void;
}

export function ComposeView({ onBack, onScheduled }: Props) {
  const [senders, setSenders] = useState<Sender[]>([]);
  const [senderId, setSenderId] = useState('');
  const [addingSender, setAddingSender] = useState(false);
  const [newSenderLabel, setNewSenderLabel] = useState('');
  const [recipients, setRecipients] = useState<string[]>([]);
  const [subject, setSubject] = useState('');
  const [delaySec, setDelaySec] = useState(0);
  const [hourlyLimit, setHourlyLimit] = useState(0);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [startTime, setStartTime] = useState<Date | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editorRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api
      .senders()
      .then((s) => {
        setSenders(s);
        if (s[0]) setSenderId(s[0].id);
      })
      .catch(() => setSenders([]));
  }, []);

  async function handleCreateSender(e: FormEvent) {
    e.preventDefault();
    const label = newSenderLabel.trim();
    if (!label) return;
    setError(null);
    try {
      const created = await api.createSender(label);
      setSenders((prev) => [...prev, created]);
      setSenderId(created.id);
      setAddingSender(false);
      setNewSenderLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create that sender');
    }
  }

  async function handleUploadList(file: File) {
    setUploading(true);
    setError(null);
    try {
      const result = await api.parseLeads(file);
      setRecipients((prev) => Array.from(new Set([...prev, ...result.emails])));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse that file');
    } finally {
      setUploading(false);
    }
  }

  function handleAttachImages(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    setAttachments((prev) => [
      ...prev,
      ...files.map((file) => ({
        id: `${file.name}-${file.size}-${Date.now()}`,
        file,
        previewUrl: URL.createObjectURL(file),
      })),
    ]);
    e.target.value = '';
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }

  async function handleSubmit() {
    setError(null);
    const body = editorRef.current?.innerHTML.trim() ?? '';
    if (!senderId || !subject || !body || recipients.length === 0) {
      setError('Please choose a sender, add a subject and body, and add at least one recipient.');
      return;
    }
    setSubmitting(true);
    try {
      await api.schedule({
        senderId,
        subject,
        body,
        recipients,
        startTime: (startTime ?? new Date()).toISOString(),
        delayBetweenEmailsSec: delaySec,
        hourlyLimit: hourlyLimit > 0 ? hourlyLimit : undefined,
      });
      onScheduled();
      onBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to schedule email');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="text-gray-400 hover:text-gray-700" aria-label="Back">
            <ArrowLeft size={18} />
          </button>
          <h2 className="text-base font-semibold text-gray-900">Compose New Email</h2>
        </div>

        <div className="relative flex items-center gap-3">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleAttachImages}
          />
          <button
            onClick={() => imageInputRef.current?.click()}
            className="relative text-gray-400 hover:text-emerald-600"
            aria-label="Attach files"
            title="Attach images (preview only - not sent by the backend in this build)"
          >
            <Paperclip size={18} />
            {attachments.length > 0 && (
              <span className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-[10px] font-semibold text-white">
                {attachments.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setPopoverOpen((v) => !v)}
            className={startTime ? 'text-emerald-600' : 'text-gray-400 hover:text-emerald-600'}
            aria-label="Schedule send time"
            title="Send later"
          >
            <Clock size={18} />
          </button>

          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="rounded-full border border-emerald-500 px-4 py-1.5 text-sm font-semibold text-emerald-600 hover:bg-emerald-50 disabled:opacity-50"
          >
            {submitting ? 'Scheduling...' : startTime ? 'Send Later' : 'Send'}
          </button>

          {popoverOpen && (
            <SendLaterPopover value={startTime} onApply={setStartTime} onClose={() => setPopoverOpen(false)} />
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4">
        <div className="flex items-center gap-2 border-b border-gray-100 py-3">
          <span className="w-16 shrink-0 text-sm text-gray-500">From</span>
          <select
            value={senderId}
            onChange={(e) => {
              if (e.target.value === '__new__') {
                setAddingSender(true);
                return;
              }
              setSenderId(e.target.value);
            }}
            className="rounded-lg border-none bg-transparent text-sm font-medium text-gray-800 focus:outline-none"
          >
            {senders.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
            <option value="__new__">+ Add new sender...</option>
          </select>

          {addingSender && (
            <form
              onSubmit={handleCreateSender}
              className="flex items-center gap-2"
            >
              <input
                autoFocus
                value={newSenderLabel}
                onChange={(e) => setNewSenderLabel(e.target.value)}
                placeholder="e.g. Sales Outreach"
                className="rounded-md border border-gray-300 px-2 py-1 text-xs focus:border-emerald-500 focus:outline-none"
              />
              <button type="submit" className="text-xs font-medium text-emerald-600 hover:text-emerald-700">
                Add
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingSender(false);
                  setNewSenderLabel('');
                }}
                className="text-xs text-gray-400 hover:text-gray-600"
              >
                Cancel
              </button>
            </form>
          )}
        </div>

        <RecipientInput
          recipients={recipients}
          onChange={setRecipients}
          onUploadFile={handleUploadList}
          uploading={uploading}
        />

        <div className="flex items-center gap-2 border-b border-gray-100 py-3">
          <span className="w-16 shrink-0 text-sm text-gray-500">Subject</span>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            className="flex-1 border-none bg-transparent text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-6 border-b border-gray-100 py-3 text-sm">
          <label className="flex items-center gap-2 text-gray-500">
            Delay between 2 emails (sec)
            <input
              type="number"
              min={0}
              value={delaySec}
              onChange={(e) => setDelaySec(Number(e.target.value))}
              className="w-16 rounded-md border border-gray-200 px-2 py-1 text-center text-gray-800 focus:border-emerald-500 focus:outline-none"
            />
          </label>
          <label className="flex items-center gap-2 text-gray-500">
            Hourly Limit
            <input
              type="number"
              min={0}
              value={hourlyLimit}
              onChange={(e) => setHourlyLimit(Number(e.target.value))}
              placeholder="00"
              className="w-16 rounded-md border border-gray-200 px-2 py-1 text-center text-gray-800 focus:border-emerald-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="mt-4 overflow-hidden rounded-lg border border-gray-200">
          <RichTextToolbar editorRef={editorRef} />
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            data-placeholder="Type Your Reply..."
            className="editor-content min-h-[220px] bg-gray-50 px-4 py-3 text-sm text-gray-800 focus:outline-none"
          />
        </div>

        {attachments.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-3">
            {attachments.map((a) => (
              <div key={a.id} className="group relative w-32 overflow-hidden rounded-lg border border-gray-200 bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={a.previewUrl} alt={a.file.name} className="h-20 w-full object-cover" />
                <div className="px-2 py-1">
                  <p className="truncate text-xs font-medium text-gray-700">{a.file.name}</p>
                  <p className="text-[11px] text-gray-400">{(a.file.size / (1024 * 1024)).toFixed(1)} MB</p>
                </div>
                <button
                  onClick={() => removeAttachment(a.id)}
                  className="absolute right-1 top-1 hidden rounded-full bg-black/50 p-0.5 text-white group-hover:block"
                  aria-label="Remove attachment"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}

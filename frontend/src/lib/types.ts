export type EmailStatus = 'SCHEDULED' | 'RATE_LIMITED_DELAYED' | 'SENDING' | 'SENT' | 'FAILED' | 'CANCELLED';

export interface EmailJob {
  id: string;
  recipient: string;
  subject: string;
  body: string;
  scheduledAt: string;
  sentAt?: string | null;
  status: EmailStatus;
  senderLabel?: string;
  senderEmail?: string;
  previewUrl?: string | null;
}

export interface Sender {
  id: string;
  label: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
}

export interface Counts {
  scheduled: number;
  sent: number;
}

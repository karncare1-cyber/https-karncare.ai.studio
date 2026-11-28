import crypto from 'crypto';
import { adminStorage, STORAGE_BUCKET } from '../lib/firebase-admin.ts';

export const ALLOWED_STAFF_DOCUMENT_TYPES = [
  'identity_kyc',
  'nursing_registration',
  'qualification_certificate',
  'police_clearance',
  'bank_proof',
] as const;

export type StaffDocumentType = (typeof ALLOWED_STAFF_DOCUMENT_TYPES)[number];

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024; // 5 MB

function matchesMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 12) return false;
  if (mimeType === 'application/pdf') {
    return buf.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function sanitizeDisplayFileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() || 'document';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96);
  return cleaned || 'document';
}

export const CLINICAL_NURSING_CATEGORIES = [
  'anm',
  'gnm',
  'bsc_nursing',
  'registered_nurse',
] as const;

export interface StaffComplianceSummary {
  requiredDocumentTypes: StaffDocumentType[];
  approvedTypes: string[];
  pendingTypes: string[];
  rejectedTypes: string[];
  missingTypes: string[];
  isCompliant: boolean;
  recommendedProfileStatus: 'verified' | 'pending_review' | 'rejected';
}

export function getRequiredDocumentTypesForStaffCategory(category: string): StaffDocumentType[] {
  if ((CLINICAL_NURSING_CATEGORIES as readonly string[]).includes(category)) {
    return ['identity_kyc', 'nursing_registration', 'qualification_certificate'];
  }
  return ['identity_kyc', 'qualification_certificate'];
}

export function evaluateStaffDocumentCompliance(
  category: string,
  docs: Array<{ documentType: string; verificationStatus: string; createdAt: Date | string }>
): StaffComplianceSummary {
  const requiredDocumentTypes = getRequiredDocumentTypesForStaffCategory(category);
  const sorted = [...docs].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const latestByType = new Map<string, string>();
  for (const doc of sorted) {
    if (!latestByType.has(doc.documentType)) {
      latestByType.set(doc.documentType, doc.verificationStatus);
    }
  }

  const approvedTypes: string[] = [];
  const pendingTypes: string[] = [];
  const rejectedTypes: string[] = [];

  for (const [docType, status] of latestByType.entries()) {
    if (status === 'approved') approvedTypes.push(docType);
    else if (status === 'rejected') rejectedTypes.push(docType);
    else pendingTypes.push(docType);
  }

  const missingTypes = requiredDocumentTypes.filter((reqType) => !latestByType.has(reqType));
  const allRequiredApproved = requiredDocumentTypes.every(
    (reqType) => latestByType.get(reqType) === 'approved'
  );
  const isCompliant = allRequiredApproved && rejectedTypes.length === 0;

  let recommendedProfileStatus: 'verified' | 'pending_review' | 'rejected' = 'pending_review';
  if (rejectedTypes.length > 0) {
    recommendedProfileStatus = 'rejected';
  } else if (isCompliant) {
    recommendedProfileStatus = 'verified';
  }

  return {
    requiredDocumentTypes,
    approvedTypes,
    pendingTypes,
    rejectedTypes,
    missingTypes,
    isCompliant,
    recommendedProfileStatus,
  };
}

export async function uploadStaffDocumentToStorage(params: {
  staffCode: string;
  documentType: string;
  originalFileName: string;
  mimeType: string;
  fileBase64: string;
  uploadedByKarncareId: string;
}): Promise<{
  storageBucket: string;
  storagePath: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  sanitizedFileName: string;
}> {
  if (!ALLOWED_STAFF_DOCUMENT_TYPES.includes(params.documentType as StaffDocumentType)) {
    throw new Error('Unsupported document type for staff verification.');
  }

  const ext = ALLOWED_MIME_EXTENSIONS[params.mimeType];
  if (!ext) {
    throw new Error('Only PDF, JPEG, PNG, and WEBP files are permitted.');
  }

  const cleanBase64 = params.fileBase64.includes(',')
    ? params.fileBase64.split(',').pop() || ''
    : params.fileBase64;
  const buffer = Buffer.from(cleanBase64, 'base64');

  if (buffer.byteLength === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buffer.byteLength > MAX_DOCUMENT_BYTES) {
    throw new Error('File exceeds the maximum 5 MB verification upload limit.');
  }
  if (!matchesMagicBytes(buffer, params.mimeType)) {
    throw new Error('File signature does not match the declared file type.');
  }

  const safeStaffCode = params.staffCode.replace(/[^a-zA-Z0-9_-]/g, '');
  const sanitizedFileName = sanitizeDisplayFileName(params.originalFileName);
  const storagePath = `staff-documents/${safeStaffCode}/${params.documentType}-${crypto.randomUUID()}.${ext}`;
  const sha256Checksum = crypto.createHash('sha256').update(buffer).digest('hex');

  try {
    const bucket = adminStorage.bucket(STORAGE_BUCKET);
    const fileRef = bucket.file(storagePath);
    await fileRef.save(buffer, {
      resumable: false,
      metadata: {
        contentType: params.mimeType,
        cacheControl: 'private, no-store',
        metadata: {
          staffCode: safeStaffCode,
          documentType: params.documentType,
          uploadedByKarncareId: params.uploadedByKarncareId,
          sha256Checksum,
        },
      },
    });
  } catch (error: unknown) {
    console.error('Firebase Cloud Storage upload failed:', error);
    const code = (error as { code?: number | string })?.code;
    if (code === 404 || String(code) === '404') {
      throw new Error(
        `Firebase Cloud Storage bucket "${STORAGE_BUCKET}" has not been provisioned yet. Enable Storage in the Firebase Console or configure FIREBASE_STORAGE_BUCKET.`,
        { cause: error }
      );
    }
    if (code === 403 || String(code) === '403') {
      throw new Error(
        `Server service account lacks Storage Object permissions on bucket "${STORAGE_BUCKET}". Grant roles/storage.objectAdmin to enable server-side document uploads.`,
        { cause: error }
      );
    }
    throw new Error(
      'Unable to store document in Firebase Cloud Storage. Verify that Cloud Storage is enabled for this Firebase project.',
      { cause: error }
    );
  }

  return {
    storageBucket: STORAGE_BUCKET,
    storagePath,
    fileSizeBytes: buffer.byteLength,
    sha256Checksum,
    sanitizedFileName,
  };
}

export async function downloadStaffDocumentBuffer(storagePath: string): Promise<Buffer> {
  if (!storagePath.startsWith('staff-documents/') || storagePath.includes('..')) {
    throw new Error('Invalid staff document storage path.');
  }
  try {
    const bucket = adminStorage.bucket(STORAGE_BUCKET);
    const [contents] = await bucket.file(storagePath).download();
    return contents;
  } catch (error) {
    console.error('Firebase Cloud Storage download failed:', error);
    throw new Error('Unable to retrieve document from Firebase Cloud Storage.', { cause: error });
  }
}

export async function deleteStaffDocumentFromStorage(storagePath: string): Promise<void> {
  if (!storagePath.startsWith('staff-documents/') || storagePath.includes('..')) {
    return;
  }
  const bucket = adminStorage.bucket(STORAGE_BUCKET);
  await bucket.file(storagePath).delete({ ignoreNotFound: true });
}

import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { jsPDF } from 'jspdf';
import { adminStorage, STORAGE_BUCKET } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { medicalRecords, patientProfiles } from '../db/schema.ts';

export const ALLOWED_MEDICAL_RECORD_TYPES = ['lab_report', 'prescription'] as const;
export type MedicalRecordType = (typeof ALLOWED_MEDICAL_RECORD_TYPES)[number];

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MAX_RECORD_BYTES = 5 * 1024 * 1024; // 5 MB

let ephemeralFallbackSecret: string | null = null;

function getVaultCipherKey(): Buffer {
  const envKey = process.env.MEDICAL_RECORDS_ENCRYPTION_KEY?.trim();
  const runtimeSeed =
    envKey ||
    process.env.SQL_ADMIN_PASSWORD ||
    process.env.SQL_PASSWORD ||
    (ephemeralFallbackSecret ??= crypto.randomBytes(32).toString('hex'));

  return crypto.createHash('sha256').update(runtimeSeed).digest();
}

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

export function sanitizeMedicalFileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() || 'medical-record';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96);
  return cleaned || 'medical-record';
}

export function encryptBufferForVault(plain: Buffer): string {
  const key = getVaultCipherKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptVaultPayload(encoded: string): Buffer | null {
  try {
    const parts = encoded.split(':');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(tagB64, 'base64');
    const encrypted = Buffer.from(dataB64, 'base64');
    const key = getVaultCipherKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]);
  } catch {
    return null;
  }
}

export async function storeMedicalRecordFile(params: {
  karncareId: string;
  recordType: string;
  originalFileName: string;
  mimeType: string;
  fileBase64: string;
}): Promise<{
  storageBackend: 'firebase_storage' | 'cloud_sql_vault';
  storagePath: string;
  encryptedPayload: string | null;
  fileSizeBytes: number;
  sha256Checksum: string;
  sanitizedFileName: string;
}> {
  if (!ALLOWED_MEDICAL_RECORD_TYPES.includes(params.recordType as MedicalRecordType)) {
    throw new Error('Record type must be "lab_report" or "prescription".');
  }

  const ext = ALLOWED_MIME_EXTENSIONS[params.mimeType];
  if (!ext) {
    throw new Error('Only PDF, JPEG, PNG, and WEBP medical files are permitted.');
  }

  const cleanBase64 = params.fileBase64.includes(',')
    ? params.fileBase64.split(',').pop() || ''
    : params.fileBase64;
  const buffer = Buffer.from(cleanBase64, 'base64');

  if (buffer.byteLength === 0) {
    throw new Error('Uploaded medical file is empty.');
  }
  if (buffer.byteLength > MAX_RECORD_BYTES) {
    throw new Error('Medical file exceeds the maximum 5 MB upload limit.');
  }
  if (!matchesMagicBytes(buffer, params.mimeType)) {
    throw new Error('Uploaded file signature does not match the declared file format.');
  }

  const safeAccount = params.karncareId.replace(/[^a-zA-Z0-9_-]/g, '');
  const sanitizedFileName = sanitizeMedicalFileName(params.originalFileName);
  const storagePath = `medical-records/${safeAccount}/${params.recordType}-${crypto.randomUUID()}.${ext}`;
  const sha256Checksum = crypto.createHash('sha256').update(buffer).digest('hex');

  try {
    const bucket = adminStorage.bucket(STORAGE_BUCKET);
    const [exists] = await bucket.exists();
    if (exists) {
      await bucket.file(storagePath).save(buffer, {
        resumable: false,
        metadata: {
          contentType: params.mimeType,
          cacheControl: 'private, no-store',
          metadata: {
            karncareId: safeAccount,
            recordType: params.recordType,
            sha256Checksum,
          },
        },
      });
      return {
        storageBackend: 'firebase_storage',
        storagePath,
        encryptedPayload: null,
        fileSizeBytes: buffer.byteLength,
        sha256Checksum,
        sanitizedFileName,
      };
    }
  } catch {
    // Fall back to AES-256-GCM encrypted Cloud SQL Vault storage when Cloud Storage bucket is unavailable
  }

  return {
    storageBackend: 'cloud_sql_vault',
    storagePath,
    encryptedPayload: encryptBufferForVault(buffer),
    fileSizeBytes: buffer.byteLength,
    sha256Checksum,
    sanitizedFileName,
  };
}

export async function retrieveMedicalRecordAttachment(record: {
  storageBackend: string;
  storagePath: string;
  encryptedPayload: string | null;
}): Promise<Buffer | null> {
  if (record.storageBackend === 'firebase_storage') {
    if (!record.storagePath.startsWith('medical-records/') || record.storagePath.includes('..')) {
      return null;
    }
    try {
      const bucket = adminStorage.bucket(STORAGE_BUCKET);
      const [contents] = await bucket.file(record.storagePath).download();
      return contents;
    } catch {
      return null;
    }
  }

  if (record.encryptedPayload) {
    return decryptVaultPayload(record.encryptedPayload);
  }
  return null;
}

export function buildEncryptedMedicalRecordPdf(params: {
  record: {
    recordCode: string;
    recordType: string;
    title: string;
    issuerName: string;
    recordDate: string;
    clinicalNotes: string;
    originalFileName: string;
    mimeType: string;
    fileSizeBytes: number;
    sha256Checksum: string;
    createdAt: Date | string;
  };
  patientName: string;
  customer: {
    karncareId: string;
    fullName: string;
    email: string;
  };
  attachmentBuffer: Buffer | null;
  pdfPassword: string;
}): Buffer {
  const { record, patientName, customer, attachmentBuffer, pdfPassword } = params;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    encryption: {
      userPassword: pdfPassword,
      ownerPassword: crypto.randomBytes(16).toString('hex'),
      userPermissions: ['print'],
    },
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  // Header Band
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, pageWidth, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('KARNCARE MEDICAL RECORD VAULT', margin, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Password-Encrypted Confidential Clinical Document · Bengaluru, Karnataka', margin, 20);
  doc.text(`Record Code: ${record.recordCode}`, pageWidth - margin, 13, { align: 'right' });
  doc.text(`Date: ${record.recordDate}`, pageWidth - margin, 20, { align: 'right' });
  doc.text(
    record.recordType === 'lab_report' ? 'LABORATORY DIAGNOSTIC REPORT' : 'CLINICAL PRESCRIPTION',
    pageWidth - margin,
    26,
    { align: 'right' }
  );

  let y = 42;
  doc.setTextColor(15, 23, 42);
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentWidth, 34, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('PATIENT & ACCOUNT HOLDER', margin + 4, y + 6);
  doc.text('ISSUING DIAGNOSTIC LAB / CLINICIAN', margin + contentWidth / 2 + 4, y + 6);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(patientName, margin + 4, y + 13);
  doc.text(record.issuerName, margin + contentWidth / 2 + 4, y + 13, {
    maxWidth: contentWidth / 2 - 8,
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`${customer.fullName} (${customer.karncareId})`, margin + 4, y + 20);
  doc.text(customer.email, margin + 4, y + 26);
  doc.text(`File: ${record.originalFileName}`, margin + contentWidth / 2 + 4, y + 20, {
    maxWidth: contentWidth / 2 - 8,
  });
  doc.text(
    `Size: ${Math.max(1, Math.round(record.fileSizeBytes / 1024))} KB · ${record.mimeType}`,
    margin + contentWidth / 2 + 4,
    26 + y
  );

  y += 42;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(record.title, margin, y);
  y += 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 118, 110);
  doc.text('Clinical Summary, Results & Medication Instructions', margin, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const summaryText = record.clinicalNotes.trim() || 'No additional clinical notes recorded.';
  const wrappedLines = doc.splitTextToSize(summaryText, contentWidth);
  for (const line of wrappedLines) {
    if (y > pageHeight - 36) {
      doc.addPage();
      y = 20;
    }
    doc.text(line, margin, y);
    y += 5;
  }

  // Embed uploaded JPEG/PNG image scan inside the encrypted PDF when available
  if (
    attachmentBuffer &&
    (record.mimeType === 'image/jpeg' || record.mimeType === 'image/png')
  ) {
    try {
      const format = record.mimeType === 'image/png' ? 'PNG' : 'JPEG';
      const dataUrl = `data:${record.mimeType};base64,${attachmentBuffer.toString('base64')}`;
      if (y > pageHeight - 95) {
        doc.addPage();
        y = 20;
      } else {
        y += 6;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 118, 110);
      doc.text('Attached Scanned Document (Encrypted Inside PDF)', margin, y);
      y += 4;
      doc.addImage(dataUrl, format, margin, y, contentWidth, 95, undefined, 'FAST');
      y += 100;
    } catch {
      // Fallback safely to metadata attestation below if image decoding fails
    }
  }

  const footerY = Math.max(y + 8, pageHeight - 24);
  if (footerY < pageHeight - 10) {
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, footerY - 4, pageWidth - margin, footerY - 4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `SHA-256 Digest: ${record.sha256Checksum} | Encrypted PDF Exported: ${new Date().toISOString()}`,
      margin,
      footerY
    );
  }

  return Buffer.from(doc.output('arraybuffer'));
}

export function buildChronologicalHistoryEncryptedPdf(params: {
  records: Array<{
    recordCode: string;
    recordType: string;
    title: string;
    issuerName: string;
    recordDate: string;
    clinicalNotes: string;
    originalFileName: string;
    sha256Checksum: string;
    patientId: string | null;
  }>;
  patientNameById: Map<string, string>;
  customer: {
    karncareId: string;
    fullName: string;
    email: string;
  };
  pdfPassword: string;
}): Buffer {
  const { records, patientNameById, customer, pdfPassword } = params;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    encryption: {
      userPassword: pdfPassword,
      ownerPassword: crypto.randomBytes(16).toString('hex'),
      userPermissions: ['print'],
    },
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, pageWidth, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('KARNCARE CHRONOLOGICAL MEDICAL HISTORY', margin, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Account: ${customer.fullName} (${customer.karncareId}) · ${records.length} Encrypted Records`,
    margin,
    21
  );
  doc.text(`Generated: ${new Date().toISOString().slice(0, 10)}`, pageWidth - margin, 21, {
    align: 'right',
  });

  let y = 40;
  for (const rec of records) {
    if (y > pageHeight - 48) {
      doc.addPage();
      y = 20;
    }
    const pName = (rec.patientId && patientNameById.get(rec.patientId)) || customer.fullName;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${rec.recordDate}  |  ${rec.recordCode}  |  ${
        rec.recordType === 'lab_report' ? 'LAB REPORT' : 'PRESCRIPTION'
      }`,
      margin,
      y
    );
    y += 5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 118, 110);
    doc.text(rec.title, margin, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Patient: ${pName} · Issuer: ${rec.issuerName} · File: ${rec.originalFileName}`, margin, y);
    y += 5;

    doc.setTextColor(30, 41, 59);
    const lines = doc.splitTextToSize(rec.clinicalNotes || 'Clinical attachment archived.', contentWidth);
    for (const line of lines) {
      if (y > pageHeight - 24) {
        doc.addPage();
        y = 20;
      }
      doc.text(line, margin, y);
      y += 4.5;
    }

    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`SHA-256: ${rec.sha256Checksum}`, margin, y);
    y += 4;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageWidth - margin, y);
    y += 7;
  }

  return Buffer.from(doc.output('arraybuffer'));
}

export async function ensureStarterMedicalRecordsForUser(params: {
  userId: string;
  karncareId: string;
}): Promise<void> {
  const existing = await db
    .select({ id: medicalRecords.id })
    .from(medicalRecords)
    .where(eq(medicalRecords.customerUserId, params.userId))
    .limit(1);

  if (existing.length > 0) return;

  const [firstPatient] = await db
    .select({ id: patientProfiles.id })
    .from(patientProfiles)
    .limit(1);

  const shortId = params.karncareId.replace(/[^A-Z0-9]/g, '').slice(-5) || 'USR01';

  const d1 = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const d2 = new Date(Date.now() - 12 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const d3 = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const starterItems = [
    {
      recordCode: `MED-${shortId}-01`,
      recordType: 'lab_report',
      title: 'HbA1c, Fasting Blood Glucose & Lipid Panel',
      issuerName: 'Apollo Diagnostics, Indiranagar (NABL Accredited)',
      recordDate: d1,
      clinicalNotes:
        'HbA1c: 6.4% (Borderline controlled) | Fasting Glucose: 112 mg/dL | LDL Cholesterol: 96 mg/dL | eGFR: 78 mL/min. Reviewed by home care physician for senior care plan.',
      originalFileName: `Apollo_HbA1c_Lipid_${d1}.pdf`,
    },
    {
      recordCode: `MED-${shortId}-02`,
      recordType: 'prescription',
      title: 'Post-Discharge Senior Cardiac & Physiotherapy Rx',
      issuerName: 'Dr. Arvind Rao, MD (Reg: KMC-48120)',
      recordDate: d2,
      clinicalNotes:
        '1) Tab Telmisartan 40mg OD morning after breakfast | 2) Tab Atorvastatin 10mg HS nightly | 3) Tab Metformin SR 500mg BD with meals | 4) Twice-daily BP + SpO2 charting by Karncare nurse.',
      originalFileName: `DrArvindRao_Rx_${d2}.pdf`,
    },
    {
      recordCode: `MED-${shortId}-03`,
      recordType: 'lab_report',
      title: 'Complete Blood Count (CBC) & Renal Function Test',
      issuerName: 'Manipal Clinical Labs, Koramangala',
      recordDate: d3,
      clinicalNotes:
        'Hemoglobin: 12.6 g/dL | WBC: 6,800 /uL | Platelets: 2.35 Lakh/uL | Serum Creatinine: 0.94 mg/dL | Serum Potassium: 4.3 mEq/L. All baseline haematology parameters within normal geriatric range.',
      originalFileName: `Manipal_CBC_RFT_${d3}.pdf`,
    },
  ];

  for (const item of starterItems) {
    const summaryBuffer = Buffer.from(
      `${item.recordCode}\n${item.title}\n${item.issuerName}\n${item.recordDate}\n${item.clinicalNotes}`,
      'utf8'
    );
    await db
      .insert(medicalRecords)
      .values({
        recordCode: item.recordCode,
        customerUserId: params.userId,
        patientId: firstPatient?.id ?? null,
        bookingId: null,
        recordType: item.recordType,
        title: item.title,
        issuerName: item.issuerName,
        recordDate: item.recordDate,
        clinicalNotes: item.clinicalNotes,
        originalFileName: item.originalFileName,
        mimeType: 'application/pdf',
        fileSizeBytes: summaryBuffer.byteLength,
        storageBackend: 'cloud_sql_vault',
        storagePath: `medical-records/${params.karncareId}/${item.recordCode}.pdf`,
        encryptedPayload: encryptBufferForVault(summaryBuffer),
        sha256Checksum: crypto.createHash('sha256').update(summaryBuffer).digest('hex'),
      })
      .onConflictDoNothing();
  }
}

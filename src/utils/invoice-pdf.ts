import { jsPDF } from 'jspdf';
import { maskMobileNumber } from './phone-mask.ts';

export interface InvoicePdfInput {
  invoice: {
    id: string;
    invoiceNumber: string;
    bookingId: string;
    issuerName: string;
    issuerGstin: string;
    serviceFeePaise: number;
    travelFeePaise: number;
    platformFeePaise: number;
    discountPaise: number;
    gstPaise: number;
    totalPaise: number;
    paymentStatus: string;
    issuedAt: string;
  };
  booking?: {
    bookingCode: string;
    bookingType: string;
    shiftDurationHours?: number | null;
    is24HourDuty?: boolean;
    status: string;
    locality: string;
    address: string;
    scheduledStart?: string;
  };
  customer: {
    karncareId: string;
    fullName: string;
    email: string;
    mobile?: string;
  };
  patientName?: string;
  serviceDescription: string;
  providerOrStaffLabel: string;
}

function formatInrAscii(paise: number): string {
  const absInr = (Math.abs(paise) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${paise < 0 ? '-' : ''}Rs. ${absInr}`;
}

export function computeInvoiceTaxSummary(invoice: InvoicePdfInput['invoice']) {
  const preTaxSubtotalPaise =
    invoice.serviceFeePaise +
    invoice.travelFeePaise +
    invoice.platformFeePaise -
    invoice.discountPaise;
  const cgstPaise = Math.floor(invoice.gstPaise / 2);
  const sgstPaise = invoice.gstPaise - cgstPaise;
  const effectiveGstPercent =
    preTaxSubtotalPaise > 0
      ? Math.round((invoice.gstPaise / preTaxSubtotalPaise) * 1000) / 10
      : 0;

  return {
    preTaxSubtotalPaise,
    cgstPaise,
    sgstPaise,
    effectiveGstPercent,
  };
}

export function generateKarncareInvoicePdf(input: InvoicePdfInput): {
  blob: Blob;
  fileName: string;
} {
  const { invoice, booking, customer, patientName, serviceDescription, providerOrStaffLabel } = input;
  const { preTaxSubtotalPaise, cgstPaise, sgstPaise, effectiveGstPercent } = computeInvoiceTaxSummary(invoice);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  // Top Header Band
  doc.setFillColor(15, 118, 110); // Teal-700
  doc.rect(0, 0, pageWidth, 34, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('KARNCARE', margin, 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Healthcare Marketplace & Clinical Care Coordination · Bengaluru, Karnataka', margin, 21);
  doc.text(`Issuer: ${invoice.issuerName}`, margin, 27);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('TAX INVOICE', pageWidth - margin, 14, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Invoice No: ${invoice.invoiceNumber}`, pageWidth - margin, 21, { align: 'right' });
  doc.text(`GSTIN: ${invoice.issuerGstin || '29AAKCK4829L1Z5'}`, pageWidth - margin, 27, { align: 'right' });

  // Reset text color
  let y = 44;
  doc.setTextColor(15, 23, 42);

  // Metadata two-column box
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentWidth, 36, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('BILLED TO (CUSTOMER & PATIENT)', margin + 4, y + 6);
  doc.text('BOOKING & SUPPLY DETAILS', margin + contentWidth / 2 + 4, y + 6);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`${customer.fullName} (${customer.karncareId})`, margin + 4, y + 12);
  doc.text(`Booking: ${booking?.bookingCode || invoice.bookingId.slice(0, 12)}`, margin + contentWidth / 2 + 4, y + 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const contactLine = customer.mobile
    ? `Email: ${customer.email} · Mobile: ${maskMobileNumber(customer.mobile)}`
    : `Email: ${customer.email}`;
  doc.text(contactLine, margin + 4, y + 18);
  if (patientName) {
    doc.text(`Patient: ${patientName}`, margin + 4, y + 23.5);
  }
  const addressLine = booking?.address || 'Bengaluru, Karnataka';
  const wrappedAddress = doc.splitTextToSize(`Service Site: ${addressLine}`, contentWidth / 2 - 8);
  doc.text(wrappedAddress.slice(0, 2), margin + 4, y + 29);

  const issuedStr = new Date(invoice.issuedAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  doc.text(`Issued: ${issuedStr}`, margin + contentWidth / 2 + 4, y + 18);
  doc.text(
    `Service Status: ${(booking?.status || 'completed').replace(/_/g, ' ').toUpperCase()}`,
    margin + contentWidth / 2 + 4,
    y + 23.5
  );
  doc.text(
    `Payment Status: ${invoice.paymentStatus.toUpperCase()} · Place of Supply: Karnataka (29)`,
    margin + contentWidth / 2 + 4,
    y + 29
  );

  y += 44;

  // Assigned Partner / Service Summary Strip
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`Service Description: ${serviceDescription}`, margin, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Assigned Caregiver / Partner: ${providerOrStaffLabel}`, margin, y);

  y += 8;

  // Itemised Table Header
  const colX = {
    item: margin + 3,
    sac: margin + 96,
    amount: margin + contentWidth - 3,
  };

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, contentWidth, 8, 'FD');
  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('ITEMISED CHARGE DESCRIPTION', colX.item, y + 5.5);
  doc.text('SAC / HSN', colX.sac, y + 5.5);
  doc.text('AMOUNT (INR)', colX.amount, y + 5.5, { align: 'right' });

  y += 8;

  const isEquipmentOrPharmacy =
    booking?.bookingType === 'equipment_rental' || booking?.bookingType === 'pharmacy_order';

  const lineItems: Array<{ label: string; sublabel: string; sac: string; amountPaise: number }> = [
    {
      label: isEquipmentOrPharmacy
        ? 'Medical Equipment / Pharmacy Supply Fee'
        : 'Primary Healthcare & Caregiver Service Fee',
      sublabel: isEquipmentOrPharmacy
        ? 'Taxable supply @ 12% GST'
        : 'Clinical / Home Care Services (Healthcare GST Exemption SAC 999312)',
      sac: isEquipmentOrPharmacy ? '9019 / 3004' : '999312',
      amountPaise: invoice.serviceFeePaise,
    },
    {
      label: 'Travel & Site Dispatch Allowance',
      sublabel: 'Bengaluru local transit & shift arrival logistics',
      sac: '9964',
      amountPaise: invoice.travelFeePaise,
    },
    {
      label: 'Karncare Platform Facilitation & Coordination Fee',
      sublabel: 'Marketplace coordination, OTP/GPS attendance audit & 24h Ops oversight',
      sac: '998599',
      amountPaise: invoice.platformFeePaise,
    },
  ];

  if (invoice.discountPaise > 0) {
    lineItems.push({
      label: 'Customer Service Credit / Referral Discount Applied',
      sublabel: 'Deducted from customer_service_credit ledger',
      sac: '-',
      amountPaise: -invoice.discountPaise,
    });
  }

  for (const row of lineItems) {
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 13, margin + contentWidth, y + 13);

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(row.label, colX.item, y + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(row.sublabel, colX.item, y + 10);

    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(row.sac, colX.sac, y + 6.5);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatInrAscii(row.amountPaise), colX.amount, y + 6.5, { align: 'right' });

    y += 13;
  }

  y += 6;

  // Tax & Platform Fee Breakdown Summary Box (Right-aligned + Explicit Disclosure)
  const summaryX = margin + 74;
  const summaryW = contentWidth - 74;

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(summaryX, y, summaryW, 44, 2, 2, 'FD');

  let sy = y + 7;
  const drawSummaryRow = (label: string, val: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 9.5 : 8.5);
    doc.setTextColor(bold ? 15 : 51, bold ? 23 : 65, bold ? 42 : 85);
    doc.text(label, summaryX + 4, sy);
    doc.text(val, summaryX + summaryW - 4, sy, { align: 'right' });
    sy += 6.5;
  };

  drawSummaryRow('Taxable / Net Subtotal (incl. Platform Fee)', formatInrAscii(preTaxSubtotalPaise));
  drawSummaryRow('  Platform Facilitation Fee Component', formatInrAscii(invoice.platformFeePaise));
  drawSummaryRow('Central GST (CGST)', formatInrAscii(cgstPaise));
  drawSummaryRow('State GST (SGST - Karnataka)', formatInrAscii(sgstPaise));
  drawSummaryRow(`Total GST (${effectiveGstPercent}% effective)`, formatInrAscii(invoice.gstPaise));

  doc.setDrawColor(148, 163, 184);
  doc.line(summaryX + 4, sy - 3, summaryX + summaryW - 4, sy - 3);
  sy += 2;
  drawSummaryRow('GRAND TOTAL PAID', formatInrAscii(invoice.totalPaise), true);

  // Left side Tax Compliance Note beside Summary Box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Tax & Fee Transparency Notes', margin, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  const taxNotes = doc.splitTextToSize(
    '1. Platform Facilitation Fee (' +
      formatInrAscii(invoice.platformFeePaise) +
      ') is itemised separately from clinical caregiver wages.\n' +
      '2. Intra-state supply in Karnataka splits applicable GST equally into CGST and SGST.\n' +
      '3. Pure clinical nursing services may carry 0% GST under Notification No. 12/2017-CT(R), while platform facilitation or medical equipment rentals carry applicable GST.\n' +
      '4. No unreceipted cash is payable directly to staff.',
    68
  );
  doc.text(taxNotes, margin, y + 12);

  // Footer
  const footerY = 272;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, footerY, pageWidth - margin, footerY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Karncare Technology Marketplace · ${invoice.issuerName} · Computer-generated GST Invoice (${invoice.invoiceNumber})`,
    margin,
    footerY + 6
  );

  const blob = doc.output('blob');
  const safeFile = `${invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  return { blob, fileName: safeFile };
}

export function downloadKarncareInvoicePdf(input: InvoicePdfInput): string {
  const { blob, fileName } = generateKarncareInvoicePdf(input);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return fileName;
}

export function generateBillingHistoryPdf(params: {
  items: InvoicePdfInput[];
  customer: InvoicePdfInput['customer'];
  serviceCreditPaise?: number;
}): { blob: Blob; fileName: string } {
  const { items, customer, serviceCreditPaise = 0 } = params;
  if (items.length === 0) {
    throw new Error('No completed care invoices or payment receipts available to export.');
  }

  const sortedItems = [...items].sort(
    (a, b) => new Date(b.invoice.issuedAt).getTime() - new Date(a.invoice.issuedAt).getTime()
  );

  const totalServiceFeePaise = sortedItems.reduce((s, x) => s + x.invoice.serviceFeePaise, 0);
  const totalTravelFeePaise = sortedItems.reduce((s, x) => s + x.invoice.travelFeePaise, 0);
  const totalPlatformFeePaise = sortedItems.reduce((s, x) => s + x.invoice.platformFeePaise, 0);
  const totalDiscountPaise = sortedItems.reduce((s, x) => s + x.invoice.discountPaise, 0);
  const totalGstPaise = sortedItems.reduce((s, x) => s + x.invoice.gstPaise, 0);
  const totalPaidPaise = sortedItems.reduce((s, x) => s + x.invoice.totalPaise, 0);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const drawPageFooter = (pageNum: number) => {
    const fy = pageHeight - 12;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, fy - 3, pageWidth - margin, fy - 3);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `KARNCARE Healthcare Marketplace · Completed Billing History & Receipts (${customer.karncareId})`,
      margin,
      fy + 1.5
    );
    doc.text(`Page ${pageNum}`, pageWidth - margin, fy + 1.5, { align: 'right' });
  };

  let pageNumber = 1;
  // Header Banner
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, pageWidth, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('KARNCARE', margin, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.text('Completed Care Invoices & Consolidated Payment Receipts', margin, 20);
  doc.text('Lavikarnshika Home Nursing Services LLP · GSTIN 29AAKCK4829L1Z5', margin, 26);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('BILLING HISTORY STATEMENT', pageWidth - margin, 13, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Exported: ${new Date().toLocaleDateString('en-IN', { dateStyle: 'medium' })}`,
    pageWidth - margin,
    20,
    { align: 'right' }
  );
  doc.text(`${sortedItems.length} Completed Receipt(s)`, pageWidth - margin, 26, {
    align: 'right',
  });

  let y = 40;

  // Customer & Statement Totals Box
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentWidth, 30, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('ACCOUNT HOLDER', margin + 4, y + 6);
  doc.text('CONSOLIDATED STATEMENT TOTALS', margin + contentWidth / 2 + 4, y + 6);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`${customer.fullName} (${customer.karncareId})`, margin + 4, y + 12.5);
  doc.text(`Total Paid: ${formatInrAscii(totalPaidPaise)}`, margin + contentWidth / 2 + 4, y + 12.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  const stmtContactLine = customer.mobile
    ? `Email: ${customer.email} · Mobile: ${maskMobileNumber(customer.mobile)}`
    : `Email: ${customer.email}`;
  doc.text(stmtContactLine, margin + 4, y + 18.5);
  doc.text(
    `Available Service Credit Balance: ${formatInrAscii(serviceCreditPaise)}`,
    margin + 4,
    y + 24.5
  );

  doc.text(
    `Care & Travel: ${formatInrAscii(totalServiceFeePaise + totalTravelFeePaise)} · Platform: ${formatInrAscii(totalPlatformFeePaise)}`,
    margin + contentWidth / 2 + 4,
    y + 18.5
  );
  doc.text(
    `Discounts: -${formatInrAscii(totalDiscountPaise)} · Total GST: ${formatInrAscii(totalGstPaise)}`,
    margin + contentWidth / 2 + 4,
    y + 24.5
  );

  y += 38;

  // Section 1: Summary Table Header
  const drawTableHeader = (topY: number) => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(margin, topY, contentWidth, 8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    doc.text('DATE', margin + 2.5, topY + 5.2);
    doc.text('INVOICE & BOOKING', margin + 24, topY + 5.2);
    doc.text('CARE SERVICE / PARTNER', margin + 68, topY + 5.2);
    doc.text('GST', margin + 146, topY + 5.2, { align: 'right' });
    doc.text('TOTAL PAID', margin + contentWidth - 2.5, topY + 5.2, { align: 'right' });
    return topY + 8;
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Completed Care Invoices & Payment Receipts Ledger', margin, y);
  y += 4;
  y = drawTableHeader(y);

  for (const item of sortedItems) {
    if (y + 18 > pageHeight - 22) {
      drawPageFooter(pageNumber);
      doc.addPage();
      pageNumber += 1;
      y = 18;
      y = drawTableHeader(y);
    }

    const dateStr = new Date(item.invoice.issuedAt).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 14, margin + contentWidth, y + 14);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(dateStr, margin + 2.5, y + 5.5);
    doc.text(item.invoice.paymentStatus.toUpperCase(), margin + 2.5, y + 10.5);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(item.invoice.invoiceNumber, margin + 24, y + 5.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.booking?.bookingCode || item.invoice.bookingId.slice(0, 10), margin + 24, y + 10.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    const titleClip = doc.splitTextToSize(item.serviceDescription, 62)[0] || item.serviceDescription;
    doc.text(titleClip, margin + 68, y + 5.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(100, 116, 139);
    const partnerClip =
      doc.splitTextToSize(item.providerOrStaffLabel, 62)[0] || item.providerOrStaffLabel;
    doc.text(partnerClip, margin + 68, y + 10.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(formatInrAscii(item.invoice.gstPaise), margin + 146, y + 6.5, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatInrAscii(item.invoice.totalPaise), margin + contentWidth - 2.5, y + 6.5, {
      align: 'right',
    });

    y += 14;
  }

  y += 10;

  // Section 2: Individual Itemised Payment Receipts
  if (y + 36 > pageHeight - 22) {
    drawPageFooter(pageNumber);
    doc.addPage();
    pageNumber += 1;
    y = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Itemised Payment Receipts & Tax Breakdown', margin, y);
  y += 5;

  for (const item of sortedItems) {
    if (y + 36 > pageHeight - 22) {
      drawPageFooter(pageNumber);
      doc.addPage();
      pageNumber += 1;
      y = 18;
    }

    const tax = computeInvoiceTaxSummary(item.invoice);
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(margin, y, contentWidth, 30, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 118, 110);
    doc.text(
      `RECEIPT ${item.invoice.invoiceNumber} · ${item.booking?.bookingCode || 'COMPLETED'}`,
      margin + 4,
      y + 6
    );
    doc.setTextColor(15, 23, 42);
    doc.text(`PAID ${formatInrAscii(item.invoice.totalPaise)}`, margin + contentWidth - 4, y + 6, {
      align: 'right',
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `Service: ${item.serviceDescription} · Caregiver/Partner: ${item.providerOrStaffLabel}`,
      margin + 4,
      y + 12
    );
    doc.text(
      `Site: ${item.booking?.address || 'Bengaluru, Karnataka'} · Issued ${new Date(
        item.invoice.issuedAt
      ).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`,
      margin + 4,
      y + 17.5
    );
    doc.text(
      `Fee Breakdown — Care: ${formatInrAscii(item.invoice.serviceFeePaise)} · Travel: ${formatInrAscii(
        item.invoice.travelFeePaise
      )} · Platform: ${formatInrAscii(item.invoice.platformFeePaise)} · Discount: -${formatInrAscii(
        item.invoice.discountPaise
      )} · CGST: ${formatInrAscii(tax.cgstPaise)} · SGST: ${formatInrAscii(tax.sgstPaise)}`,
      margin + 4,
      y + 23.5
    );
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Issuer: ${item.invoice.issuerName} · GSTIN ${item.invoice.issuerGstin || '29AAKCK4829L1Z5'} · Status: ${item.invoice.paymentStatus.toUpperCase()}`,
      margin + 4,
      y + 28
    );

    y += 34;
  }

  drawPageFooter(pageNumber);

  const blob = doc.output('blob');
  const safeId = customer.karncareId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const dateTag = new Date().toISOString().slice(0, 10);
  const fileName = `KARNCARE_Billing_History_${safeId}_${dateTag}.pdf`;
  return { blob, fileName };
}

export function downloadBillingHistoryPdf(params: {
  items: InvoicePdfInput[];
  customer: InvoicePdfInput['customer'];
  serviceCreditPaise?: number;
}): string {
  const { blob, fileName } = generateBillingHistoryPdf(params);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return fileName;
}

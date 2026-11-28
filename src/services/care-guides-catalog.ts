import type { CareGuideItem } from '../types/karncare.ts';

export const CARE_GUIDES_CATALOG: CareGuideItem[] = [
  {
    id: 'cg-proper-bandaging',
    code: 'GUIDE-01',
    title: 'Proper Bandaging & Sterile Wound Dressing',
    category: 'wound_care',
    categoryLabel: 'Wound & Bandage Care',
    difficulty: 'Essential',
    durationSeconds: 180,
    durationLabel: '03:00',
    instructor: 'Sr. Staff Nurse Kavitha R. (GNM, KNC #48219)',
    summary:
      'Step-by-step sterile dressing technique for post-surgical incisions, venous ulcers, and minor skin tears using figure-8 compression without restricting circulation.',
    suppliesNeeded: [
      'Alcohol hand rub & clean nitrile gloves',
      'Sterile normal saline (0.9% NaCl) & non-woven gauze',
      'Non-adherent primary wound pad & 3-inch crepe/elastic bandage',
      'Hypoallergenic micropore tape & bandage scissors',
    ],
    safetyEscalationNote:
      'Seek immediate nurse/doctor review if fingers or toes distal to the bandage turn cold, pale, bluish, or tingle, or if fresh blood soaks through two layers.',
    chapters: [
      {
        timestampSec: 0,
        title: 'Hand Hygiene & Sterile Field Setup',
        caption:
          'Wash hands for 20 seconds, wear clean gloves, and lay out sterile gauze packs without touching the wound-contact center.',
        visualCue: 'hygiene_prep',
      },
      {
        timestampSec: 42,
        title: 'Saline Irrigation & Center-Out Cleaning',
        caption:
          'Gently irrigate the wound with sterile saline. Pat dry from the cleanest center outward using one swipe per gauze swab.',
        visualCue: 'saline_clean',
      },
      {
        timestampSec: 90,
        title: 'Primary Pad & Figure-8 Bandage Wrap',
        caption:
          'Center the non-adherent pad, then wrap from distal to proximal overlapping 50% width per turn in a smooth figure-8 pattern.',
        visualCue: 'figure_eight_wrap',
      },
      {
        timestampSec: 138,
        title: 'Capillary Refill & Circulation Check',
        caption:
          'Secure ends with micropore tape (never over the joint crease) and press a nailbed below the wrap—pink color must return within 2 seconds.',
        visualCue: 'circulation_check',
      },
    ],
  },
  {
    id: 'cg-vital-signs-monitoring',
    code: 'GUIDE-02',
    title: 'Basic Vital Signs Monitoring (BP, Pulse, SpO2 & Temp)',
    category: 'vitals_monitoring',
    categoryLabel: 'Vitals Monitoring',
    difficulty: 'Essential',
    durationSeconds: 210,
    durationLabel: '03:30',
    instructor: 'Dr. Raghavendra Rao (MD Internal Medicine, KMC #71204)',
    summary:
      'Accurate home measurement of blood pressure, radial pulse rate, oxygen saturation, and body temperature for elderly and post-hospitalized patients.',
    suppliesNeeded: [
      'Validated upper-arm digital BP monitor with correctly sized cuff',
      'Fingertip pulse oximeter (warm, nail-polish-free finger)',
      'Digital clinical thermometer & alcohol wipe',
      'Vitals chart / Karncare shift handover logbook',
    ],
    safetyEscalationNote:
      'Escalate immediately or trigger Emergency SOS if SpO2 drops below 92%, systolic BP is > 180 or < 90 mmHg, or temperature exceeds 102°F (38.9°C).',
    chapters: [
      {
        timestampSec: 0,
        title: '5-Minute Seated Rest & Posture',
        caption:
          'Have the patient rest quietly for 5 minutes with back supported, legs uncrossed, and arm resting at heart level.',
        visualCue: 'patient_rest',
      },
      {
        timestampSec: 48,
        title: 'Upper-Arm Blood Pressure Cuff Alignment',
        caption:
          'Place the cuff 2 cm above the elbow crease directly on bare skin, aligning the artery marker over the inner brachial artery.',
        visualCue: 'bp_cuff',
      },
      {
        timestampSec: 105,
        title: 'Radial Pulse & Pulse Oximeter Reading',
        caption:
          'Count radial pulse for 30–60 seconds noting rhythm regularity, and wait 15 seconds for a steady SpO2 waveform on the index finger.',
        visualCue: 'pulse_ox',
      },
      {
        timestampSec: 160,
        title: 'Temperature Log & Baseline Comparison',
        caption:
          'Clean thermometer tip, measure axillary or oral temperature until beep, and record all 4 vitals with time of measurement.',
        visualCue: 'vitals_log',
      },
    ],
  },
  {
    id: 'cg-bed-to-chair-transfer',
    code: 'GUIDE-03',
    title: 'Safe Bed-to-Wheelchair Patient Transfer',
    category: 'mobility_transfer',
    categoryLabel: 'Mobility & Transfers',
    difficulty: 'Intermediate',
    durationSeconds: 165,
    durationLabel: '02:45',
    instructor: 'Sr. Physiotherapist & Care Trainer Manoj Kumar (KCPT #1984)',
    summary:
      'Ergonomic pivot-transfer method using wheelchair brake locks and a transfer belt to prevent patient falls and caregiver lumbar strain.',
    suppliesNeeded: [
      'Non-skid footwear for the patient',
      'Transfer / gait belt (fitted snugly around waist)',
      'Wheelchair positioned at 30–45° angle with brakes locked',
    ],
    safetyEscalationNote:
      'Pause transfer and lay the patient back safely if sudden dizziness, chest tightness, or knee buckling occurs during standing.',
    chapters: [
      {
        timestampSec: 0,
        title: 'Wheelchair Positioning & Brake Lock Check',
        caption:
          'Angle the wheelchair alongside the bed on the patient’s stronger side, lock both wheel brakes, and swing footrests clear.',
        visualCue: 'wheelchair_lock',
      },
      {
        timestampSec: 45,
        title: 'Dangle Check at Bedside',
        caption:
          'Assist the patient to sit upright on the bed edge for 30 seconds to check for postural dizziness before standing.',
        visualCue: 'bedside_sit',
      },
      {
        timestampSec: 95,
        title: 'Knee Block & Smooth Pivot Transfer',
        caption:
          'Hold the gait belt—never pull by the patient’s arms—brace knees softly, rise together on count of three, and pivot into the chair.',
        visualCue: 'pivot_transfer',
      },
    ],
  },
  {
    id: 'cg-glucometer-insulin',
    code: 'GUIDE-04',
    title: 'Blood Glucose Check & Safe Insulin Pen Technique',
    category: 'diabetes_care',
    categoryLabel: 'Diabetes Care',
    difficulty: 'Essential',
    durationSeconds: 185,
    durationLabel: '03:05',
    instructor: 'BSc Nurse Divya Menon (KNC #59012)',
    summary:
      'Pain-minimized lateral fingertip lancing, accurate glucometer strip sampling, and subcutaneous insulin site rotation.',
    suppliesNeeded: [
      'Glucometer, unexpired test strips & sterile single-use lancet',
      'Prescribed insulin pen with fresh 4mm/5mm needle',
      'Puncture-proof sharps container & cotton swab',
    ],
    safetyEscalationNote:
      'If blood sugar reads below 70 mg/dL (hypoglycemia) with sweating or confusion, give 15g fast-acting glucose immediately if conscious and call clinician.',
    chapters: [
      {
        timestampSec: 0,
        title: 'Warm Wash & Lateral Finger Prick',
        caption:
          'Wash hands with warm water and dry thoroughly. Prick the side of the fingertip—never the sensitive center pad.',
        visualCue: 'finger_prick',
      },
      {
        timestampSec: 60,
        title: 'Touch-Strip Sampling & Verification',
        caption:
          'Allow a gentle blood drop to wick into the strip edge without squeezing hard, and cross-check dose against the medication reminder.',
        visualCue: 'glucometer_read',
      },
      {
        timestampSec: 120,
        title: '2-Unit Air Shot & 10-Second Hold',
        caption:
          'Rotate abdominal or thigh sites by 2 cm, insert at 90°, press plunger fully, and hold for a slow count of 10 before withdrawing.',
        visualCue: 'insulin_pen',
      },
    ],
  },
  {
    id: 'cg-feeding-hydration-safety',
    code: 'GUIDE-05',
    title: 'Upright Feeding, Hydration & Aspiration Prevention',
    category: 'general_nursing',
    categoryLabel: 'General Nursing',
    difficulty: 'Essential',
    durationSeconds: 150,
    durationLabel: '02:30',
    instructor: 'ANM Senior Caregiver Lakshmi Devi (KNC #33910)',
    summary:
      'Safe posture alignment, pacing small sips, and post-meal upright waiting for frail seniors with mild swallowing fatigue.',
    suppliesNeeded: [
      'Adjustable backrest pillows or hospital bed elevation',
      'Small teaspoon & wide-rim cup or prescribed thickener',
      'Clean damp cloth for oral check after meals',
    ],
    safetyEscalationNote:
      'Stop feeding immediately if coughing, wet gurgly voice, or choking occurs; keep patient upright and notify Operations/doctor.',
    chapters: [
      {
        timestampSec: 0,
        title: '60° to 90° Upright Support',
        caption:
          'Elevate head and torso to 60–90 degrees with chin slightly tucked forward before offering any water or soft food.',
        visualCue: 'upright_posture',
      },
      {
        timestampSec: 55,
        title: 'Slow Pacing & Swallow Confirmation',
        caption:
          'Offer small half-spoon portions, wait for a complete swallow before the next bite, and avoid straws unless prescribed.',
        visualCue: 'paced_feeding',
      },
      {
        timestampSec: 105,
        title: '30-Minute Post-Meal Upright Rest',
        caption:
          'Check inside cheeks for pocketed food and keep the patient seated upright for at least 30 minutes after eating.',
        visualCue: 'post_meal_wait',
      },
    ],
  },
  {
    id: 'cg-oxygen-nebulizer-setup',
    code: 'GUIDE-06',
    title: 'Home Oxygen Concentrator & Nebulizer Mask Setup',
    category: 'respiratory_care',
    categoryLabel: 'Respiratory Care',
    difficulty: 'Intermediate',
    durationSeconds: 195,
    durationLabel: '03:15',
    instructor: 'Respiratory Care Nurse Arjun Hegde (BSc Nursing, KNC #61408)',
    summary:
      'Safe placement, sterile water humidifier setup, flow-meter verification against prescription, and mask sanitization.',
    suppliesNeeded: [
      'Oxygen concentrator (12+ inches from walls/curtains)',
      'Distilled/sterile water for humidifier bottle & nasal cannula',
      'Nebulizer chamber, prescribed respules & clean mask',
    ],
    safetyEscalationNote:
      'Keep oxygen equipment strictly away from open flames, diyas, incense, or kitchen stoves; never change prescribed L/min flow without doctor orders.',
    chapters: [
      {
        timestampSec: 0,
        title: 'Clearance & Power Safety Check',
        caption:
          'Position the concentrator in a well-ventilated spot directly into a wall socket (no extension cords) 1 foot away from drapes.',
        visualCue: 'concentrator_place',
      },
      {
        timestampSec: 65,
        title: 'Humidifier Fill & Flow Meter Setting',
        caption:
          'Fill humidifier bottle with distilled water between MIN and MAX lines, attach tubing, and dial flow ball to exact prescribed L/min.',
        visualCue: 'flow_check',
      },
      {
        timestampSec: 130,
        title: 'Nebulizer Mist Session & Air-Drying',
        caption:
          'Seat patient upright during nebulization until mist stops (8–10 min), then rinse chamber in warm water and air-dry on clean towel.',
        visualCue: 'nebulizer_care',
      },
    ],
  },
];

export function queryCareGuides(params: { category?: string; q?: string }): CareGuideItem[] {
  const category = (params.category || '').trim().toLowerCase();
  const q = (params.q || '').trim().toLowerCase();

  return CARE_GUIDES_CATALOG.filter((item) => {
    if (category && category !== 'all' && item.category !== category) {
      return false;
    }
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.summary.toLowerCase().includes(q) ||
      item.categoryLabel.toLowerCase().includes(q) ||
      item.instructor.toLowerCase().includes(q) ||
      item.chapters.some(
        (ch) => ch.title.toLowerCase().includes(q) || ch.caption.toLowerCase().includes(q)
      )
    );
  });
}

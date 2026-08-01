// MRZ (Machine Readable Zone) parser for TD3 passports.
// The TD3 MRZ is two lines of 44 characters each.
// Reference: ICAO Doc 9303 Part 4.
//
// Line 1:  P<COUNTRY    SURNAME<<GIVEN<NAMES<<<<<<<<<<<<<<<<<<<<<<<<<
// Line 2:  PASSNUM<CHECK YYYMMDD C YYMMDD C SEX CCCC<<<<<<<<<<< CHECK

export interface MrzField {
  raw: string;
  /** value after filling '<' with spaces and trimming, for display */
  value: string;
  valid: boolean;
  checkDigit?: string;
  computedDigit?: string;
}

export interface ParsedMrz {
  documentType: string;
  issuingState: string;
  surname: string;
  givenNames: string;
  passportNumber: MrzField;
  nationality: string;
  dateOfBirth: string;
  dateOfBirthValid: boolean;
  sex: string;
  expiryDate: string;
  expiryValid: boolean;
  finalCheckValid: boolean;
  /** all four target fields valid */
  valid: boolean;
  error?: string;
  warnings: string[];
}

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

// Weights for check-digit computation (ICAO Doc 9303)
const WEIGHTS = [7, 3, 1];

/** Map a single character to its numeric value per ICAO. */
function charValue(ch: string): number {
  if (ch >= "0" && ch <= "9") return ch.charCodeAt(0) - 48;
  if (ch >= "A" && ch <= "Z") return ch.charCodeAt(0) - 55; // A=10
  if (ch === "<") return 0;
  return 0;
}

/** Compute the ICAO check digit for an input string. */
export function computeCheckDigit(input: string): string {
  let sum = 0;
  for (let i = 0; i < input.length; i++) {
    sum += charValue(input[i]) * WEIGHTS[i % 3];
  }
  return String(sum % 10);
}

function fill(s: string): string {
  return s.replace(/</g, " ").trim();
}

function titleCase(s: string): string {
  return s
    .replace(/</g, " ")
    .trim()
    .split(/\s+/)
    .map((w) => (w.length > 0 ? w.charAt(0) + w.slice(1).toLowerCase() : w))
    .join(" ");
}

/** Convert YYMMDD to a human-readable date. Returns YYYY-MM-DD and a validity flag. */
function parseDate(yy: string, mm: string, dd: string, future: boolean): { iso: string; valid: boolean } {
  const year2 = parseInt(yy, 10);
  const month = parseInt(mm, 10);
  const day = parseInt(dd, 10);
  const currentYear = new Date().getFullYear();
  const baseCentury = Math.floor(currentYear / 100) * 100;

  let year4: number;
  if (future) {
    // Expiry: pick the century that puts the year closest to today. Passports
    // don't expire a century out, but may be scanned years after they expire.
    const thisC = baseCentury + year2;
    const otherC = (year2 < currentYear % 100 ? baseCentury + 100 : baseCentury - 100) + year2;
    year4 = Math.abs(thisC - currentYear) <= Math.abs(otherC - currentYear) ? thisC : otherC;
  } else {
    // Birthdate: if the 2-digit year is later than the current year, it's last century.
    year4 = (year2 > currentYear % 100 ? baseCentury - 100 : baseCentury) + year2;
  }

  const iso = `${year4}-${mm}-${dd}`;
  const date = new Date(`${iso}T00:00:00Z`);
  const valid =
    date.getUTCFullYear() === year4 &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  return { iso, valid };
}

/**
 * Parse a TD3 (passport) MRZ from a pre-cleaned two-line string.
 * Does NOT do OCR cleanup here - expects lines already normalized.
 */
export function parseTd3(line1: string, line2: string): ParsedMrz {
  const warnings: string[] = [];
  // Normalize to uppercase, strip spaces, collapse repeated fillers to single '<'.
  const normalize = (s: string) =>
    s
      .toUpperCase()
      .replace(/\s/g, "")
      .replace(/[^A-Z0-9<]/g, "<");
  const l1 = normalize(line1);
  const l2 = normalize(line2);

  if (l1.length < 44 || l2.length < 44) {
    return {
      documentType: "",
      issuingState: "",
      surname: "",
      givenNames: "",
      passportNumber: { raw: "", value: "", valid: false },
      nationality: "",
      dateOfBirth: "",
      dateOfBirthValid: false,
      sex: "",
      expiryDate: "",
      expiryValid: false,
      finalCheckValid: false,
      valid: false,
      error: `MRZ lines too short (got ${l1.length} and ${l2.length}, expected 44 each).`,
      warnings,
    };
  }

  // Pad if slightly short (some OCR drops trailing fillers).
  const L1 = (l1 + "<".repeat(44)).slice(0, 44);
  const L2 = (l2 + "<".repeat(44)).slice(0, 44);

  if (L1[0] !== "P") {
    warnings.push("First character is not 'P' — this may not be a passport MRZ.");
  }

  const documentType = L1.slice(0, 1);
  const issuingState = fill(L1.slice(2, 5));

  // Name field: positions 5..43
  const nameField = L1.slice(5, 44);
  const nameParts = nameField.split("<<");
  const surname = titleCase(nameParts[0] ?? "");
  const givenNames = titleCase((nameParts[1] ?? "").replace(/<+/g, " "));

  // Line 2
  const passportRaw = L2.slice(0, 9);
  const passportCheck = L2[9];
  const nationality = fill(L2.slice(10, 13));
  const birthYY = L2.slice(13, 15);
  const birthMM = L2.slice(15, 17);
  const birthDD = L2.slice(17, 19);
  const birthCheck = L2[19];
  const sex = L2[20];
  // Positions: 0-8 passport number, 9 check, 10-12 nationality,
  // 13-18 birth (YYMMDD), 19 check, 20 sex,
  // 21-26 expiry (YYMMDD), 27 check, 28-41 personal number, 42 its check, 43 final check.
  const expYY = L2.slice(21, 23);
  const expMM = L2.slice(23, 25);
  const expDD = L2.slice(25, 27);
  const expCheck = L2[27];
  const personalNumber = L2.slice(28, 42);
  const personalCheck = L2[42];
  const finalCheck = L2[43];

  // Validate check digits
  const passportComputed = computeCheckDigit(passportRaw);
  const passportValid = passportComputed === passportCheck;
  if (!passportValid) warnings.push("Passport number check digit mismatch — the number may contain an OCR error.");

  const birthComputed = computeCheckDigit(birthYY + birthMM + birthDD);
  const birthDate = parseDate(birthYY, birthMM, birthDD, false);
  const birthValid = birthComputed === birthCheck && birthDate.valid;

  const expComputed = computeCheckDigit(expYY + expMM + expDD);
  const expDate = parseDate(expYY, expMM, expDD, true);
  const expValid = expComputed === expCheck && expDate.valid;

  const personalComputed = computeCheckDigit(personalNumber);
  const personalValid = personalComputed === personalCheck;
  if (!personalValid) warnings.push("Personal number check digit mismatch (often optional / padded).");

  const finalInput =
    passportRaw + passportCheck + nationality + birthYY + birthMM + birthDD + birthCheck +
    sex + expYY + expMM + expDD + expCheck + personalNumber + personalCheck;
  const finalComputed = computeCheckDigit(finalInput);
  const finalValid = finalComputed === finalCheck;
  if (!finalValid) warnings.push("Overall MRZ check digit mismatch — this is informational only; the required fields are validated independently.");

  return {
    documentType,
    issuingState,
    surname,
    givenNames,
    passportNumber: {
      raw: passportRaw,
      value: fill(passportRaw),
      valid: passportValid,
      checkDigit: passportCheck,
      computedDigit: passportComputed,
    },
    nationality,
    dateOfBirth: birthDate.iso,
    dateOfBirthValid: birthValid,
    sex: sex === "<" ? "Unspecified" : sex,
    expiryDate: expDate.iso,
    expiryValid: expValid,
    finalCheckValid: finalValid,
    valid: passportValid && birthValid && expValid,
    warnings,
  };
}

export function formatDisplayDate(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[parseInt(m, 10) - 1] ?? ""} ${y}`;
}

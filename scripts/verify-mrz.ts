// Quick verification of MRZ parser against a known-good sample.
// TD3 sample from ICAO Doc 9303 (the "P<UTO" example).
import { parseTd3, computeCheckDigit, formatDisplayDate } from "../src/lib/mrz";

const l1 = "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<";
const l2 = "L898902C36UTO7408122F1204159ZE184226B<<<<<10";

const r = parseTd3(l1, l2);
console.log("Surname:     ", r.surname);
console.log("Given names: ", r.givenNames);
console.log("DOB (iso):   ", r.dateOfBirth, "->", formatDisplayDate(r.dateOfBirth));
console.log("DOB valid:   ", r.dateOfBirthValid);
console.log("Expiry (iso):", r.expiryDate, "->", formatDisplayDate(r.expiryDate));
console.log("Expiry valid:", r.expiryValid);
console.log("Passport#:   ", r.passportNumber.value, "valid:", r.passportNumber.valid);
console.log("Overall:     ", r.valid);
console.log("Warnings:    ", r.warnings.length ? r.warnings : "(none)");

// Expected: surname ERIKSSON, given ANNA MARIA, DOB 1974-08-12, expiry 2012-04-15
assert("surname", r.surname, "Eriksson");
assert("given", r.givenNames, "Anna Maria");
assert("dob", r.dateOfBirth, "1974-08-12");
assert("expiry", r.expiryDate, "2012-04-15");
assert("dob valid", r.dateOfBirthValid, true);
assert("expiry valid", r.expiryValid, true);
assert("passport valid", r.passportNumber.valid, true);
assert("overall", r.valid, true);

// Check digit unit checks (passport number is "L898902C3", its check digit is "6")
assert("digit L898902C3", computeCheckDigit("L898902C3"), "6");
assert("digit 740812", computeCheckDigit("740812"), "2");
assert("digit 120415", computeCheckDigit("120415"), "9");

// Composite (final) check digit over: passport+check+nationality+birth+birthcheck+sex+expiry+expirycheck+personal+personalcheck
const composite = "L898902C3" + "6" + "UTO" + "740812" + "2" + "F" + "120415" + "9" + "ZE184226B<<<<<" + "1";
console.log("composite input:", composite, "len", composite.length);
console.log("computed final digit:", computeCheckDigit(composite), "(expected 0)");

console.log("\nAll assertions passed.");

function assert(name: string, actual: unknown, expected: unknown) {
  const a = String(actual);
  const e = String(expected);
  if (a !== e) {
    console.error(`FAIL ${name}: expected "${e}", got "${a}"`);
    process.exit(1);
  }
}

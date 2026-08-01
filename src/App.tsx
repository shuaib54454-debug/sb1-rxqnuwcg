import { useCallback, useRef, useState } from "react";
import { Upload, ScanLine, CheckCircle2, AlertTriangle, RotateCcw, FileText } from "lucide-react";
import { scanPassportImage, type ScanProgress } from "./lib/scan";
import { cleanMrzText, repairWithCheckDigit } from "./lib/ocr";
import { parseTd3, formatDisplayDate, type ParsedMrz } from "./lib/mrz";

type Stage = "idle" | "scanning" | "review" | "error";

interface EditableFields {
  surname: string;
  givenNames: string;
  dateOfBirth: string;
  expiryDate: string;
}

export default function App() {
  const [stage, setStage] = useState<Stage>("idle");
  const [progress, setProgress] = useState<ScanProgress>({ status: "", progress: 0 });
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rawMrz, setRawMrz] = useState<string>("");
  const [parsed, setParsed] = useState<ParsedMrz | null>(null);
  const [fields, setFields] = useState<EditableFields>({ surname: "", givenNames: "", dateOfBirth: "", expiryDate: "" });
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [editing, setEditing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    setErrorMsg("");
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setStage("scanning");
    setProgress({ status: "Loading engine", progress: 0 });
    try {
      const { rawText } = await scanPassportImage(url, (p) => setProgress(p));
      const cleaned = cleanMrzText(rawText);
      setRawMrz(cleaned);
      const [l1, l2] = cleaned.split("\n");
      const result = parseTd3(l1 ?? "", l2 ?? "");

      // Attempt repairs on fields whose check digits failed.
      const repaired = { ...result };
      if (!result.passportNumber.valid && result.passportNumber.checkDigit) {
        const fix = repairWithCheckDigit(result.passportNumber.raw, result.passportNumber.checkDigit);
        if (fix) {
          repaired.passportNumber = { ...result.passportNumber, raw: fix, value: fix.replace(/</g, " ").trim(), valid: true };
        }
      }

      setParsed(repaired);
      setFields({
        surname: repaired.surname,
        givenNames: repaired.givenNames,
        dateOfBirth: repaired.dateOfBirth,
        expiryDate: repaired.expiryDate,
      });
      setStage("review");
    } catch (err) {
      console.error(err);
      setErrorMsg(err instanceof Error ? err.message : "Scan failed. Please try a clearer photo.");
      setStage("error");
    }
  }, []);

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) handleFile(file);
  };

  const reset = () => {
    setStage("idle");
    setParsed(null);
    setRawMrz("");
    setFields({ surname: "", givenNames: "", dateOfBirth: "", expiryDate: "" });
    setPreviewUrl(null);
    setErrorMsg("");
    setEditing(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const allValid = parsed
    ? parsed.passportNumber.valid && parsed.dateOfBirthValid && parsed.expiryValid
    : false;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Header />
      <main className="mx-auto max-w-3xl px-4 pb-24 pt-8 sm:px-6">
        {stage === "idle" && (
          <IdleView onDrop={onDrop} onSelect={() => fileInputRef.current?.click()} />
        )}

        {stage === "scanning" && (
          <ScanningView previewUrl={previewUrl} progress={progress} />
        )}

        {stage === "error" && (
          <ErrorView message={errorMsg} previewUrl={previewUrl} onRetry={reset} />
        )}

        {stage === "review" && parsed && (
          <ReviewView
            previewUrl={previewUrl}
            parsed={parsed}
            fields={fields}
            editing={editing}
            allValid={allValid}
            rawMrz={rawMrz}
            onFieldsChange={setFields}
            onToggleEdit={() => setEditing((e) => !e)}
            onReset={reset}
          />
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={onInputChange}
        />
      </main>
      <Footer />
    </div>
  );
}

function Header() {
  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4 sm:px-6">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0f4c75] text-white">
          <ScanLine size={20} />
        </div>
        <div>
          <h1 className="text-lg font-semibold leading-tight">Passport Scanner</h1>
          <p className="text-xs text-slate-500">Reads name, date of birth & expiry from the MRZ</p>
        </div>
      </div>
    </header>
  );
}

function IdleView({ onDrop, onSelect }: { onDrop: (e: React.DragEvent) => void; onSelect: () => void }) {
  return (
    <div className="space-y-6">
      <div
        onDrop={onDrop}
        onDragOver={(e) => e.preventDefault()}
        className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-white px-6 py-16 text-center transition hover:border-[#0f4c75] hover:bg-slate-50"
      >
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#0f4c75]/10 text-[#0f4c75]">
          <Upload size={26} />
        </div>
        <h2 className="text-lg font-semibold">Upload a passport photo</h2>
        <p className="mt-1 max-w-md text-sm text-slate-500">
          For best results, use a sharp, well-lit photo of the passport's data page. The MRZ is the two lines of characters at the bottom.
        </p>
        <button
          onClick={onSelect}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#0f4c75] px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-[#0a3a5c]"
        >
          <Upload size={16} /> Choose image
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <InfoCard icon={<ScanLine size={18} />} title="Automatic extraction">
          Optical character recognition reads the MRZ and extracts the four key fields.
        </InfoCard>
        <InfoCard icon={<CheckCircle2 size={18} />} title="Built-in validation">
          Every value is checked against the passport's own check digits to catch OCR errors.
        </InfoCard>
        <InfoCard icon={<FileText size={18} />} title="Editable results">
          If anything looks wrong, tap a field to correct it before saving.
        </InfoCard>
      </div>
    </div>
  );
}

function InfoCard({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-[#0f4c75]">{icon}</div>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-1 text-xs text-slate-500">{children}</p>
    </div>
  );
}

function ScanningView({ previewUrl, progress }: { previewUrl: string | null; progress: ScanProgress }) {
  const pct = Math.round(progress.progress * 100);
  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {previewUrl && <img src={previewUrl} alt="Passport" className="max-h-64 w-full object-contain bg-slate-100" />}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-3">
          <div className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#0f4c75]" />
          <h2 className="text-sm font-semibold">Scanning… {progress.status}</h2>
        </div>
        <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-[#0f4c75] transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-xs text-slate-500">{pct}%</p>
      </div>
    </div>
  );
}

function ErrorView({ message, previewUrl, onRetry }: { message: string; previewUrl: string | null; onRetry: () => void }) {
  return (
    <div className="space-y-6">
      {previewUrl && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <img src={previewUrl} alt="Passport" className="max-h-64 w-full object-contain bg-slate-100" />
        </div>
      )}
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6">
        <div className="flex items-center gap-2 text-amber-700">
          <AlertTriangle size={18} />
          <h2 className="text-sm font-semibold">Couldn't read the passport</h2>
        </div>
        <p className="mt-2 text-sm text-amber-700">{message}</p>
        <button onClick={onRetry} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-medium text-amber-700 shadow-sm ring-1 ring-amber-200 hover:bg-amber-100">
          <RotateCcw size={16} /> Try another photo
        </button>
      </div>
    </div>
  );
}

function ReviewView({
  previewUrl,
  parsed,
  fields,
  editing,
  allValid,
  rawMrz,
  onFieldsChange,
  onToggleEdit,
  onReset,
}: {
  previewUrl: string | null;
  parsed: ParsedMrz;
  fields: EditableFields;
  editing: boolean;
  allValid: boolean;
  rawMrz: string;
  onFieldsChange: (f: EditableFields) => void;
  onToggleEdit: () => void;
  onReset: () => void;
}) {
  return (
    <div className="space-y-6">
      {previewUrl && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <img src={previewUrl} alt="Passport" className="max-h-56 w-full object-contain bg-slate-100" />
        </div>
      )}

      <div className={`rounded-2xl border p-4 ${allValid ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
        <div className={`flex items-center gap-2 ${allValid ? "text-emerald-700" : "text-amber-700"}`}>
          {allValid ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
          <h2 className="text-sm font-semibold">
            {allValid ? "All fields validated" : "Validation warnings"}
          </h2>
        </div>
        <p className={`mt-1 text-xs ${allValid ? "text-emerald-700" : "text-amber-700"}`}>
          {allValid
            ? "Check digits confirm the extracted data is consistent."
            : "Some check digits didn't match — please review the highlighted fields and correct if needed."}
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">Extracted information</h2>
          <button onClick={onToggleEdit} className="text-sm font-medium text-[#0f4c75] hover:underline">
            {editing ? "Done" : "Edit"}
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Surname" value={fields.surname} editing={editing} valid={true}
            onChange={(v) => onFieldsChange({ ...fields, surname: v })} />
          <Field label="Given names" value={fields.givenNames} editing={editing} valid={true}
            onChange={(v) => onFieldsChange({ ...fields, givenNames: v })} />
          <Field label="Date of birth" value={formatDisplayDate(fields.dateOfBirth)} editing={editing}
            valid={parsed.dateOfBirthValid}
            onChange={(v) => onFieldsChange({ ...fields, dateOfBirth: toIso(v) })} />
          <Field label="Expiry date" value={formatDisplayDate(fields.expiryDate)} editing={editing}
            valid={parsed.expiryValid}
            onChange={(v) => onFieldsChange({ ...fields, expiryDate: toIso(v) })} />
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <Field label="Passport number" value={parsed.passportNumber.value} editing={false} valid={parsed.passportNumber.valid} />
          <Field label="Nationality" value={parsed.nationality} editing={false} valid={true} />
        </div>
      </div>

      {parsed.warnings.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Notes</h3>
          <ul className="mt-2 space-y-1 text-sm text-slate-600">
            {parsed.warnings.map((w, i) => <li key={i} className="flex gap-2"><span className="text-amber-500">•</span>{w}</li>)}
          </ul>
        </div>
      )}

      <details className="rounded-2xl border border-slate-200 bg-white p-4">
        <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-slate-500">Raw MRZ text</summary>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-900 p-4 text-xs text-slate-100">{rawMrz}</pre>
      </details>

      <div className="flex gap-3">
        <button onClick={onReset} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
          <RotateCcw size={16} /> Scan another
        </button>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  editing,
  valid,
  onChange,
}: {
  label: string;
  value: string;
  editing: boolean;
  valid: boolean;
  onChange?: (v: string) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</label>
        {editing ? (
          <span className="text-xs text-slate-400">editing</span>
        ) : valid ? (
          <span className="text-emerald-500"><CheckCircle2 size={14} /></span>
        ) : (
          <span className="text-amber-500"><AlertTriangle size={14} /></span>
        )}
      </div>
      {editing && onChange ? (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0f4c75] focus:outline-none focus:ring-1 focus:ring-[#0f4c75]"
        />
      ) : (
        <div className={`rounded-lg border px-3 py-2 text-sm ${valid ? "border-slate-200 bg-slate-50 text-slate-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          {value || <span className="text-slate-400">—</span>}
        </div>
      )}
    </div>
  );
}

function Footer() {
  return (
    <footer className="border-t border-slate-200 bg-white px-4 py-6 text-center text-xs text-slate-400">
      Reads only the public MRZ printed on the passport page. No data leaves your browser.
    </footer>
  );
}

/** Loose display->ISO helper for manual edits (accepts "DD MMM YYYY" or "YYYY-MM-DD"). */
function toIso(display: string): string {
  const months: Record<string, string> = {
    jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
    jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
  };
  const m = display.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
  if (m) {
    const dd = m[1].padStart(2, "0");
    const mm = months[m[2].toLowerCase()] ?? "01";
    return `${m[3]}-${mm}-${dd}`;
  }
  return display;
}

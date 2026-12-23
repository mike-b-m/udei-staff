"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import jsPDF from "jspdf";
import * as XLSX from "xlsx";
import { supabase } from "../db";

type ServicesReportPeriod = "day" | "week" | "month" | "custom";

type DiversService = {
  id: number;
  services: string | null;
  price: number | string | null;
  price_usd: number | string | null;
  price_htg: number | string | null;
  exchange_rate: number | string | null;
  out_student: boolean | null;
};

const getPaymentStatusLabel = (status: ServicesReceipt["payment_status"]) =>
  status === "unpaid" ? "Non payé" : status === "partial" ? "Partiellement payé" : "Payé";

type StudentRecord = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  faculty: string | null;
  study_year: number | null;
};

type ServicesReceipt = {
  id: number;
  created_at: string;
  student_id: number | null;
  student_name: string | null;
  faculty: string | null;
  study_year: number | string | null;
  amount: number | string | null;
  discount: number | string | null;
  amount_usd: number | string | null;
  amount_htg: number | string | null;
  discount_usd: number | string | null;
  discount_htg: number | string | null;
  exchange_rate: number | string | null;
  paid_usd: number | string | null;
  paid_htg: number | string | null;
  balance_usd: number | string | null;
  balance_htg: number | string | null;
  payment_status: "paid" | "partial" | "unpaid" | null;
  service_name: string | null;
  insert_by: string | null;
  cashier_name?: string | null;
};

type RepriseReceipt = {
  id: number;
  created_at: string;
  student_id: number;
  student_name: string;
  faculty: string;
  study_year: number | string;
  matiere: string;
  amount: number | string;
  insert_by: string | null;
  cashier_name?: string | null;
};

type RepriseReceiptItem = {
  id: number;
  receipt_id: number;
  matiere: string;
  amount: number | string;
};

type CourseCatalogEntry = {
  courses: string | null;
  faculty: string | null;
  year: number | string | null;
};

type ServiceEditor = {
  id?: number;
  services: string;
  price: string;
  priceUsd: string;
  priceHtg: string;
  exchangeRate: number | null;
  out_student: boolean;
};

type ReceiptForm = {
  serviceId: string;
  studentMode: "registered" | "external";
  studentId: string;
  externalName: string;
  externalFaculty: string;
  externalYear: string;
  discount: string;
  initialPaymentCurrency: "usd" | "htg";
  initialPaymentUsd: string;
  initialPaymentHtg: string;
  confirmExternal: boolean;
};

type ServicesReceiptPaymentForm = {
  receiptId: number;
  currency: "usd" | "htg";
  amountUsd: string;
  amountHtg: string;
};

const SERVICES_RECEIPT_SELECT =
  "id, created_at, student_id, student_name, faculty, study_year, amount, discount, amount_usd, amount_htg, discount_usd, discount_htg, exchange_rate, paid_usd, paid_htg, balance_usd, balance_htg, payment_status, service_name, insert_by";

type RepriseForm = {
  receiptId?: number;
  studentId: string;
  matieres: string[];
};

type ServicesReportRow = {
  id: number;
  createdAt: string;
  type: "Service divers" | "Reprise";
  student: string;
  faculty: string;
  studyYear: string;
  activity: string;
  amount: number;
  amountUsd: number | null;
  amountHtg: number | null;
  discount: number;
  discountUsd: number | null;
  discountHtg: number | null;
  balance: number;
  balanceUsd: number | null;
  balanceHtg: number | null;
  paymentStatus: "paid" | "partial" | "unpaid";
  cashier: string;
};

type ServicesReceiptPayment = {
  id: number;
  created_at: string;
  receipt_id: number;
  amount_usd: number | string;
  amount_htg: number | string;
  exchange_rate: number | string;
  payment_currency: "usd" | "htg" | null;
  insert_by: string | null;
};

type ServicesReportPayment = Pick<
  ServicesReceiptPayment,
  "id" | "created_at" | "receipt_id" | "amount_usd" | "amount_htg" | "payment_currency"
> & {
  service_name: string | null;
};

type RepriseReportItem = {
  receipt_id: number;
  created_at: string;
  student_name: string;
  faculty: string;
  study_year: string;
  matiere: string;
  amount: number;
  cashier: string;
};

const formatAmount = (value: unknown) =>
  Number(value || 0).toLocaleString("fr-HT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDate = (value: string) =>
  new Date(value).toLocaleString("fr-HT", { dateStyle: "medium", timeStyle: "short" });

const receiptPrintStyles = `<style>
  *{box-sizing:border-box}
  body{font-family:Arial,sans-serif;color:#1f2937;margin:20px}
  h1{color:#0077B6;font-size:18px;margin:0 0 12px;text-align:center}
  .logo-section{width:100%;text-align:center}
  .logo{display:block;width:100%;height:auto;max-height:90px;object-fit:contain}
  .info{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:15px;font-size:55%}
  .info>div{flex:1 1 28%;min-width:120px}
  .contact-info{justify-content:center;align-items:center;border-bottom:1px solid #ddd;padding:10px 0;text-align:center}
  .center{display:grid;justify-content:center;align-items:center;margin-bottom:15px;text-align:center}
  table{width:100%;border-collapse:collapse;margin-bottom:20px;font-size:50%}
  th{background:#0077B6;color:white;padding:12px;text-align:left;font-weight:bold}
  td{padding:10px;border-bottom:1px solid #ddd}
  tr:nth-child(even){background:#f9f9f9}
  .right{text-align:right}
  .total,.total-row{font-weight:bold;background:#e3f2fd}
  footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;margin-top:18px;font-size:55%}
  @page{margin:10mm}
  @media print{body{margin:0}}
</style>`;

const localDateValue = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getReportPeriodBounds = (dateValue: string, period: Exclude<ServicesReportPeriod, "custom">) => {
  const [year, month, day] = dateValue.split("-").map(Number);
  const start = new Date(year, month - 1, day);
  if (period === "week") start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  if (period === "month") start.setDate(1);

  const end = new Date(start);
  if (period === "day") end.setDate(end.getDate() + 1);
  if (period === "week") end.setDate(end.getDate() + 7);
  if (period === "month") end.setMonth(end.getMonth() + 1);
  return { start, end };
};

const isDualCurrencyService = (name: string | null | undefined) =>
  ["graduation", "coiffe"].includes((name ?? "").trim().toLocaleLowerCase());

const getServicePriceHtg = (service: DiversService) =>
  Number(service.price_htg ?? service.price ?? 0);

const getServicePriceUsd = (service: DiversService, fallbackRate: number | null) => {
  if (service.price_usd !== null && service.price_usd !== undefined) {
    const price = Number(service.price_usd);
    return price > 0 ? price : null;
  }
  const priceHtg = getServicePriceHtg(service);
  const rate = Number(service.exchange_rate ?? fallbackRate ?? 0);
  return rate > 0 && priceHtg > 0 ? priceHtg / rate : null;
};

const getStudentName = (student: Pick<StudentRecord, "first_name" | "last_name">) =>
  `${student.last_name ?? ""} ${student.first_name ?? ""}`.trim();

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7"
      >
        {children}
      </section>
    </div>
  );
}

export default function ServicesDivers() {
  const [activeTab, setActiveTab] = useState<"services" | "receipts" | "reprise" | "reports">("services");
  const [services, setServices] = useState<DiversService[]>([]);
  const [exchangeRate, setExchangeRate] = useState<number | null>(null);
  const [exchangeRateDraft, setExchangeRateDraft] = useState("");
  const [editingExchangeRate, setEditingExchangeRate] = useState(false);
  const [exchangeRateError, setExchangeRateError] = useState("");
  const [savingExchangeRate, setSavingExchangeRate] = useState(false);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [receipts, setReceipts] = useState<ServicesReceipt[]>([]);
  const [repriseReceipts, setRepriseReceipts] = useState<RepriseReceipt[]>([]);
  const [reprisePrice, setReprisePrice] = useState<number | null>(null);
  const [courseCatalog, setCourseCatalog] = useState<CourseCatalogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [serviceSearch, setServiceSearch] = useState("");
  const [receiptSearch, setReceiptSearch] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [editor, setEditor] = useState<ServiceEditor | null>(null);
  const [editorError, setEditorError] = useState("");
  const [savingService, setSavingService] = useState(false);
  const [serviceToDelete, setServiceToDelete] = useState<DiversService | null>(null);
  const [deletingService, setDeletingService] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [userRole, setUserRole] = useState<string | null>(null);
  const [roleLoadError, setRoleLoadError] = useState("");
  const [receiptToDelete, setReceiptToDelete] = useState<ServicesReceipt | null>(null);
  const [deletingReceipt, setDeletingReceipt] = useState(false);
  const [receiptDeleteError, setReceiptDeleteError] = useState("");
  const [repriseReceiptToDelete, setRepriseReceiptToDelete] = useState<RepriseReceipt | null>(null);
  const [deletingRepriseReceipt, setDeletingRepriseReceipt] = useState(false);
  const [repriseDeleteError, setRepriseDeleteError] = useState("");
  const [receiptForm, setReceiptForm] = useState<ReceiptForm | null>(null);
  const [receiptError, setReceiptError] = useState("");
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [receiptToView, setReceiptToView] = useState<ServicesReceipt | null>(null);
  const [receiptPayments, setReceiptPayments] = useState<ServicesReceiptPayment[]>([]);
  const [receiptPaymentsLoading, setReceiptPaymentsLoading] = useState(false);
  const [receiptPaymentsError, setReceiptPaymentsError] = useState("");
  const [paymentForm, setPaymentForm] = useState<ServicesReceiptPaymentForm | null>(null);
  const [paymentError, setPaymentError] = useState("");
  const [savingPayment, setSavingPayment] = useState(false);
  const [repriseSearch, setRepriseSearch] = useState("");
  const [repriseStudentSearch, setRepriseStudentSearch] = useState("");
  const [matiereSearch, setMatiereSearch] = useState("");
  const [repriseForm, setRepriseForm] = useState<RepriseForm | null>(null);
  const [repriseError, setRepriseError] = useState("");
  const [savingReprise, setSavingReprise] = useState(false);
  const [repriseReceiptToView, setRepriseReceiptToView] = useState<RepriseReceipt | null>(null);
  const [repriseReceiptItems, setRepriseReceiptItems] = useState<RepriseReceiptItem[]>([]);
  const [repriseItemsLoading, setRepriseItemsLoading] = useState(false);
  const [repriseItemsError, setRepriseItemsError] = useState("");
  const [editingReprisePrice, setEditingReprisePrice] = useState(false);
  const [reprisePriceDraft, setReprisePriceDraft] = useState("");
  const [reprisePriceError, setReprisePriceError] = useState("");
  const [savingReprisePrice, setSavingReprisePrice] = useState(false);
  const [reportPeriod, setReportPeriod] = useState<ServicesReportPeriod>("day");
  const [reportDate, setReportDate] = useState(() => localDateValue(new Date()));
  const [reportStartDate, setReportStartDate] = useState(() => localDateValue(new Date()));
  const [reportEndDate, setReportEndDate] = useState(() => localDateValue(new Date()));
  const [reportTypeFilter, setReportTypeFilter] = useState<"all" | "services" | "reprise">("all");
  const [reportActivityFilter, setReportActivityFilter] = useState("");
  const [reportRows, setReportRows] = useState<ServicesReportRow[]>([]);
  const [reportPayments, setReportPayments] = useState<ServicesReportPayment[]>([]);
  const [reportRepriseItems, setReportRepriseItems] = useState<RepriseReportItem[]>([]);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState("");

  const refreshData = useCallback(async () => {
    setLoading(true);
    setLoadError("");

    try {
      const [serviceResult, studentResult, statusResult, receiptResult, reprisePriceResult, repriseReceiptResult, courseResult, exchangeRateResult] = await Promise.all([
        supabase.from("services_divers").select("id, services, price, price_usd, price_htg, exchange_rate, out_student").order("services"),
        supabase.from("student").select("id, first_name, last_name, faculty").order("last_name"),
        supabase.from("student_status").select("id, student_id, year_study").order("id", { ascending: false }),
        supabase
          .from("services_receipt")
          .select(SERVICES_RECEIPT_SELECT)
          .order("created_at", { ascending: false })
          .limit(100),
        supabase.from("reprise_service").select("id, price").eq("id", 1).maybeSingle(),
        supabase
          .from("reprise_receipt")
          .select("id, created_at, student_id, student_name, faculty, study_year, matiere, amount, insert_by")
          .order("created_at", { ascending: false })
          .limit(100),
        supabase.from("course_program_catalog").select("courses, faculty, year").order("courses"),
        supabase.from("services_divers_exchange_rate").select("id, htg_per_usd").eq("id", 1).maybeSingle(),
      ]);

      const error = serviceResult.error ?? studentResult.error ?? statusResult.error ?? receiptResult.error ??
        reprisePriceResult.error ?? repriseReceiptResult.error ?? courseResult.error ?? exchangeRateResult.error;
      if (error) throw error;

      const yearByStudent = new Map<number, number>();
      for (const row of statusResult.data ?? []) {
        const studentId = Number(row.student_id);
        const year = Number(row.year_study);
        if (Number.isSafeInteger(studentId) && Number.isFinite(year) && !yearByStudent.has(studentId)) {
          yearByStudent.set(studentId, year);
        }
      }

      const loadedStudents: StudentRecord[] = (studentResult.data ?? []).map((student) => ({
        id: Number(student.id),
        first_name: student.first_name,
        last_name: student.last_name,
        faculty: student.faculty,
        study_year: yearByStudent.get(Number(student.id)) ?? null,
      }));

      const receiptRows = (receiptResult.data ?? []) as ServicesReceipt[];
      const repriseRows = (repriseReceiptResult.data ?? []) as RepriseReceipt[];
      const profileIds = [...new Set([
        ...receiptRows.map((receipt) => receipt.insert_by),
        ...repriseRows.map((receipt) => receipt.insert_by),
      ].filter((id): id is string => Boolean(id)))];
      let cashierNames = new Map<string, string>();
      if (profileIds.length > 0) {
        const { data: profiles, error: profilesError } = await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", profileIds);
        if (profilesError) throw profilesError;
        cashierNames = new Map((profiles ?? []).map((profile) => [profile.id, profile.full_name ?? profile.id]));
      }

      setServices((serviceResult.data ?? []) as DiversService[]);
      setExchangeRate(exchangeRateResult.data ? Number(exchangeRateResult.data.htg_per_usd) : null);
      setStudents(loadedStudents);
      setReprisePrice(reprisePriceResult.data ? Number(reprisePriceResult.data.price) : null);
      setCourseCatalog((courseResult.data ?? []) as CourseCatalogEntry[]);
      setReceipts(receiptRows.map((receipt) => ({
        ...receipt,
        cashier_name: receipt.insert_by ? cashierNames.get(receipt.insert_by) ?? receipt.insert_by : null,
      })));
      setRepriseReceipts(repriseRows.map((receipt) => ({
        ...receipt,
        cashier_name: receipt.insert_by ? cashierNames.get(receipt.insert_by) ?? receipt.insert_by : null,
      })));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Impossible de charger les données des services.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  useEffect(() => {
    let isCurrent = true;
    const loadUserRole = async () => {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) {
        if (isCurrent) setRoleLoadError(`Impossible de vérifier le rôle du compte : ${userError.message}`);
        return;
      }
      if (!user) {
        if (isCurrent) setUserRole(null);
        return;
      }
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      if (!isCurrent) return;
      if (profileError) {
        setRoleLoadError(`Impossible de vérifier le rôle du compte : ${profileError.message}`);
        return;
      }
      setUserRole(profile?.role ?? null);
    };
    void loadUserRole();
    return () => {
      isCurrent = false;
    };
  }, []);

  const validReportCustomRange = Boolean(reportStartDate && reportEndDate && reportStartDate <= reportEndDate);

  useEffect(() => {
    if (activeTab !== "reports") return;
    let isCurrent = true;

    const loadReport = async () => {
      if (reportPeriod === "custom" && !validReportCustomRange) {
        setReportRows([]);
        setReportPayments([]);
        setReportRepriseItems([]);
        setReportError(reportStartDate && reportEndDate
          ? "La date de début doit précéder ou correspondre à la date de fin."
          : "Sélectionnez une date de début et une date de fin.");
        setReportLoading(false);
        return;
      }

      setReportLoading(true);
      setReportError("");
      const bounds = reportPeriod === "custom"
        ? {
            start: new Date(`${reportStartDate}T00:00:00`),
            end: new Date(`${reportEndDate}T00:00:00`),
          }
        : getReportPeriodBounds(reportDate, reportPeriod);
      if (reportPeriod === "custom") bounds.end.setDate(bounds.end.getDate() + 1);

      try {
        const loadServiceReceipts = async () => {
          const rows: ServicesReceipt[] = [];
          for (let offset = 0; ; offset += 1000) {
            const { data, error } = await supabase
              .from("services_receipt")
              .select(SERVICES_RECEIPT_SELECT)
              .gte("created_at", bounds.start.toISOString())
              .lt("created_at", bounds.end.toISOString())
              .order("created_at", { ascending: false })
              .range(offset, offset + 999);
            if (error) throw error;
            const page = (data ?? []) as ServicesReceipt[];
            rows.push(...page);
            if (page.length < 1000) return rows;
          }
        };

        const loadRepriseReceipts = async () => {
          const rows: RepriseReceipt[] = [];
          for (let offset = 0; ; offset += 1000) {
            const { data, error } = await supabase
              .from("reprise_receipt")
              .select("id, created_at, student_id, student_name, faculty, study_year, matiere, amount, insert_by")
              .gte("created_at", bounds.start.toISOString())
              .lt("created_at", bounds.end.toISOString())
              .order("created_at", { ascending: false })
              .range(offset, offset + 999);
            if (error) throw error;
            const page = (data ?? []) as RepriseReceipt[];
            rows.push(...page);
            if (page.length < 1000) return rows;
          }
        };

        const loadServicePayments = async () => {
          const rows: ServicesReportPayment[] = [];
          for (let offset = 0; ; offset += 1000) {
            const { data, error } = await supabase
              .from("services_receipt_payments")
              .select("id, created_at, receipt_id, amount_usd, amount_htg, payment_currency")
              .gte("created_at", bounds.start.toISOString())
              .lt("created_at", bounds.end.toISOString())
              .order("created_at", { ascending: true })
              .order("id", { ascending: true })
              .range(offset, offset + 999);
            if (error) throw error;
            const page = (data ?? []) as Omit<ServicesReportPayment, "service_name">[];
            rows.push(...page.map((payment) => ({ ...payment, service_name: null })));
            if (page.length < 1000) return rows;
          }
        };

        const [serviceReceipts, repriseRows, paymentRows] = await Promise.all([
          loadServiceReceipts(),
          loadRepriseReceipts(),
          loadServicePayments(),
        ]);
        const repriseReceiptIds = repriseRows.map((receipt) => receipt.id);
        const repriseItems: RepriseReceiptItem[] = [];
        for (let offset = 0; offset < repriseReceiptIds.length; offset += 1000) {
          const { data, error } = await supabase
            .from("reprise_receipt_items")
            .select("id, receipt_id, matiere, amount")
            .in("receipt_id", repriseReceiptIds.slice(offset, offset + 1000))
            .order("id");
          if (error) throw error;
          repriseItems.push(...(data ?? []) as RepriseReceiptItem[]);
        }
        const repriseItemsByReceipt = new Map<number, RepriseReceiptItem[]>();
        for (const item of repriseItems) {
          const items = repriseItemsByReceipt.get(item.receipt_id) ?? [];
          items.push(item);
          repriseItemsByReceipt.set(item.receipt_id, items);
        }
        const paymentServiceNames = new Map<number, string | null>();
        const paymentReceiptIds = [...new Set(paymentRows.map((payment) => payment.receipt_id))];
        for (let offset = 0; offset < paymentReceiptIds.length; offset += 1000) {
          const { data, error } = await supabase
            .from("services_receipt")
            .select("id, service_name")
            .in("id", paymentReceiptIds.slice(offset, offset + 1000));
          if (error) throw error;
          for (const receipt of data ?? []) {
            paymentServiceNames.set(Number(receipt.id), receipt.service_name);
          }
        }
        const servicePaymentRows = paymentRows.map((payment) => ({
          ...payment,
          service_name: paymentServiceNames.get(payment.receipt_id) ?? null,
        }));
        const creatorIds = [...new Set([
          ...serviceReceipts.map((receipt) => receipt.insert_by),
          ...repriseRows.map((receipt) => receipt.insert_by),
        ].filter((id): id is string => Boolean(id)))];
        const cashierNames = new Map<string, string>();
        for (let offset = 0; offset < creatorIds.length; offset += 1000) {
          const { data, error } = await supabase
            .from("profiles")
            .select("id, full_name")
            .in("id", creatorIds.slice(offset, offset + 1000));
          if (error) throw error;
          for (const profile of data ?? []) cashierNames.set(profile.id, profile.full_name ?? profile.id);
        }

        const serviceReportRows: ServicesReportRow[] = serviceReceipts.map((receipt) => {
          const isDualCurrency = receipt.amount_usd !== null && receipt.amount_htg !== null;
          return {
            id: receipt.id,
            createdAt: receipt.created_at,
            type: "Service divers",
            student: receipt.student_name || "Nom non renseigné",
            faculty: receipt.faculty || "—",
            studyYear: String(receipt.study_year ?? "—"),
            activity: receipt.service_name || "Service non renseigné",
            amount: isDualCurrency ? Number(receipt.paid_htg) || 0 : Number(receipt.amount) || 0,
            amountUsd: isDualCurrency ? Number(receipt.paid_usd) || 0 : null,
            amountHtg: isDualCurrency ? Number(receipt.paid_htg) || 0 : null,
            discount: Number(receipt.discount) || 0,
            discountUsd: isDualCurrency ? Number(receipt.discount_usd) || 0 : null,
            discountHtg: isDualCurrency ? Number(receipt.discount_htg) || 0 : null,
            balance: isDualCurrency ? Number(receipt.balance_htg) || 0 : 0,
            balanceUsd: isDualCurrency ? Number(receipt.balance_usd) || 0 : null,
            balanceHtg: isDualCurrency ? Number(receipt.balance_htg) || 0 : null,
            paymentStatus: receipt.payment_status ?? "paid",
            cashier: receipt.insert_by ? cashierNames.get(receipt.insert_by) ?? receipt.insert_by : "Non renseigné",
          };
        });
        const repriseReportRows: ServicesReportRow[] = repriseRows.map((receipt) => ({
          id: receipt.id,
          createdAt: receipt.created_at,
          type: "Reprise",
          student: receipt.student_name || "Nom non renseigné",
          faculty: receipt.faculty || "—",
          studyYear: String(receipt.study_year ?? "—"),
          activity: receipt.matiere || "Matière non renseignée",
          amount: Number(receipt.amount) || 0,
          amountUsd: null,
          amountHtg: null,
          discount: 0,
          discountUsd: null,
          discountHtg: null,
          balance: 0,
          balanceUsd: null,
          balanceHtg: null,
          paymentStatus: "paid",
          cashier: receipt.insert_by ? cashierNames.get(receipt.insert_by) ?? receipt.insert_by : "Non renseigné",
        }));
        const repriseCashiers = new Map(repriseRows.map((receipt) => [
          receipt.id,
          receipt.insert_by ? cashierNames.get(receipt.insert_by) ?? receipt.insert_by : "Non renseigné",
        ]));
        const repriseReportItems: RepriseReportItem[] = repriseRows.flatMap((receipt) => {
          const items = repriseItemsByReceipt.get(receipt.id);
          const fallbackItems = items?.length ? items : [{
            id: 0,
            receipt_id: receipt.id,
            matiere: receipt.matiere,
            amount: receipt.amount,
          }];
          return fallbackItems.map((item) => ({
            receipt_id: receipt.id,
            created_at: receipt.created_at,
            student_name: receipt.student_name || "Nom non renseigné",
            faculty: receipt.faculty || "—",
            study_year: String(receipt.study_year ?? "—"),
            matiere: item.matiere,
            amount: Number(item.amount) || 0,
            cashier: repriseCashiers.get(receipt.id) ?? "Non renseigné",
          }));
        });

        if (isCurrent) {
          setReportRows([...serviceReportRows, ...repriseReportRows].sort(
            (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
          ));
          setReportPayments(servicePaymentRows);
          setReportRepriseItems(repriseReportItems);
        }
      } catch (error) {
        if (isCurrent) {
          setReportRows([]);
          setReportPayments([]);
          setReportRepriseItems([]);
          setReportError(error instanceof Error ? error.message : "Impossible de charger le rapport.");
        }
      } finally {
        if (isCurrent) setReportLoading(false);
      }
    };

    void loadReport();
    return () => {
      isCurrent = false;
    };
  }, [activeTab, reportPeriod, reportDate, reportStartDate, reportEndDate, validReportCustomRange]);

  const visibleServices = useMemo(() => {
    const search = serviceSearch.trim().toLocaleLowerCase();
    return services.filter((service) => (service.services ?? "").toLocaleLowerCase().includes(search));
  }, [services, serviceSearch]);

  const visibleReceipts = useMemo(() => {
    const search = receiptSearch.trim().toLocaleLowerCase();
    return receipts.filter((receipt) =>
      `${receipt.student_name ?? ""} ${receipt.service_name ?? ""} ${receipt.faculty ?? ""}`
        .toLocaleLowerCase()
        .includes(search)
    );
  }, [receipts, receiptSearch]);

  const visibleRepriseReceipts = useMemo(() => {
    const search = repriseSearch.trim().toLocaleLowerCase();
    return repriseReceipts.filter((receipt) =>
      `${receipt.student_name} ${receipt.faculty} ${receipt.matiere}`.toLocaleLowerCase().includes(search)
    );
  }, [repriseReceipts, repriseSearch]);

  const visibleStudents = useMemo(() => {
    const search = studentSearch.trim().toLocaleLowerCase();
    if (!search) return students;
    return students.filter((student) =>
      `${getStudentName(student)} ${student.faculty ?? ""}`.toLocaleLowerCase().includes(search)
    );
  }, [students, studentSearch]);

  const selectedService = receiptForm
    ? services.find((service) => String(service.id) === receiptForm.serviceId) ?? null
    : null;
  const selectedStudent = receiptForm?.studentMode === "registered"
    ? students.find((student) => String(student.id) === receiptForm.studentId) ?? null
    : null;
  const selectedRepriseStudent = repriseForm
    ? students.find((student) => String(student.id) === repriseForm.studentId) ?? null
    : null;
  const repriseSubjects = useMemo(() => {
    return [...new Set(courseCatalog
      .map((course) => course.courses?.trim())
      .filter((course): course is string => Boolean(course)))].sort((left, right) => left.localeCompare(right));
  }, [courseCatalog]);
  const visibleRepriseSubjects = useMemo(() => {
    const search = matiereSearch.trim().toLocaleLowerCase();
    return repriseSubjects.filter((subject) => subject.toLocaleLowerCase().includes(search));
  }, [repriseSubjects, matiereSearch]);
  const visibleRepriseStudents = useMemo(() => {
    const search = repriseStudentSearch.trim().toLocaleLowerCase();
    return students.filter((student) =>
      student.faculty && student.study_year &&
      (!search || `${getStudentName(student)} ${student.faculty}`.toLocaleLowerCase().includes(search))
    );
  }, [students, repriseStudentSearch]);
  const filteredReportRows = useMemo(() => reportRows.filter((row) =>
    (reportTypeFilter === "all" || (reportTypeFilter === "services" ? row.type === "Service divers" : row.type === "Reprise")) &&
    (!reportActivityFilter || (
      row.type === "Service divers"
        ? row.activity === reportActivityFilter
        : reportRepriseItems.some((item) => item.receipt_id === row.id && item.matiere === reportActivityFilter)
    ))
  ), [reportRows, reportTypeFilter, reportActivityFilter, reportRepriseItems]);
  const reportActivities = useMemo(() => [...new Set([
    ...reportRows.filter((row) => row.type === "Service divers").map((row) => row.activity),
    ...reportPayments.map((payment) => payment.service_name).filter((name): name is string => Boolean(name)),
    ...reportRepriseItems.map((item) => item.matiere),
  ])].sort((left, right) => left.localeCompare(right)), [reportRows, reportPayments, reportRepriseItems]);
  const filteredReportRepriseItems = reportRepriseItems.filter((item) =>
    reportTypeFilter === "all" || reportTypeFilter === "reprise"
  ).filter((item) => !reportActivityFilter || item.matiere === reportActivityFilter);
  const repriseReceiptTotals = new Map(
    filteredReportRows
      .filter((row) => row.type === "Reprise")
      .map((row) => [row.id, row.amount])
  );
  const filteredReportPayments = reportPayments.filter((payment) =>
    (reportTypeFilter === "all" || reportTypeFilter === "services") &&
    (!reportActivityFilter || payment.service_name === reportActivityFilter)
  );
  const reportPaymentsWithoutCurrency = filteredReportPayments.filter((payment) => payment.payment_currency === null).length;
  const reportTotalHtg = filteredReportRows
    .filter((row) => row.type === "Service divers" && !isDualCurrencyService(row.activity))
    .reduce((sum, row) => sum + (row.amountHtg ?? row.amount), 0) +
    filteredReportRepriseItems.reduce((sum, item) => sum + item.amount, 0) +
    filteredReportPayments
      .filter((payment) => payment.payment_currency === "htg")
      .reduce((sum, payment) => sum + Number(payment.amount_htg || 0), 0);
  const reportTotalUsd = filteredReportPayments
    .filter((payment) => payment.payment_currency === "usd")
    .reduce((sum, payment) => sum + Number(payment.amount_usd || 0), 0);
  const reportBalanceHtg = filteredReportRows.reduce((sum, row) => sum + (row.balanceHtg ?? row.balance), 0);
  const reportBalanceUsd = filteredReportRows.reduce((sum, row) => sum + (row.balanceUsd ?? 0), 0);
  const reportTotalDiscountHtg = filteredReportRows.reduce((sum, row) => sum + (row.discountHtg ?? row.discount), 0);
  const reportTotalDiscountUsd = filteredReportRows.reduce((sum, row) => sum + (row.discountUsd ?? 0), 0);
  const reportPeriodLabel = reportPeriod === "day" ? "Jour" : reportPeriod === "week" ? "Semaine" : reportPeriod === "month" ? "Mois" : "Intervalle personnalisé";
  const reportStart = reportPeriod === "custom"
    ? new Date(`${reportStartDate || localDateValue(new Date())}T00:00:00`)
    : getReportPeriodBounds(reportDate, reportPeriod).start;
  const reportEnd = reportPeriod === "custom"
    ? new Date(`${reportEndDate || reportStartDate || localDateValue(new Date())}T00:00:00`)
    : getReportPeriodBounds(reportDate, reportPeriod).end;
  const reportEndLabel = reportPeriod === "custom" ? reportEnd : new Date(reportEnd.getTime() - 1);
  const reportPeriodText = reportPeriod === "custom" && !validReportCustomRange
    ? "Intervalle invalide"
    : `${reportStart.toLocaleDateString("fr-HT")} au ${reportEndLabel.toLocaleDateString("fr-HT")}`;
  const reportTypeLabel = reportTypeFilter === "all" ? "Toutes les catégories" : reportTypeFilter === "services" ? "Services divers" : "Reprises";
  const reportFilenamePeriod = reportPeriod === "custom" ? `${reportStartDate}-${reportEndDate}` : reportDate;
  const selectedIsDualCurrency = isDualCurrencyService(selectedService?.services);
  const selectedExchangeRate = Number(selectedService?.exchange_rate ?? exchangeRate ?? 0);
  const selectedPriceHtg = selectedService ? getServicePriceHtg(selectedService) : 0;
  const selectedPriceUsd = selectedService ? getServicePriceUsd(selectedService, exchangeRate) ?? 0 : 0;
  const selectedPrice = selectedIsDualCurrency ? selectedPriceHtg : Number(selectedService?.price ?? 0);

  const updateDualPrice = (currency: "usd" | "htg", value: string) => {
    setEditor((current) => {
      if (!current) return current;
      const rate = exchangeRate ?? current.exchangeRate;
      if (currency === "usd") {
        const amount = Number(value);
        return {
          ...current,
          priceUsd: value,
          exchangeRate: rate,
          priceHtg: value && rate && Number.isFinite(amount) ? (amount * rate).toFixed(2) : "",
        };
      }
      const amount = Number(value);
      return {
        ...current,
        priceHtg: value,
        exchangeRate: rate,
        priceUsd: value && rate && Number.isFinite(amount) ? (amount / rate).toFixed(2) : "",
      };
    });
  };

  const updateInitialPayment = (currency: "usd" | "htg", value: string) => {
    setReceiptForm((current) => {
      if (!current) return current;
      const rate = selectedExchangeRate;
      if (currency === "usd") {
        const amount = Number(value);
        return {
          ...current,
          initialPaymentUsd: value,
          initialPaymentHtg: value && rate && Number.isFinite(amount) ? (amount * rate).toFixed(2) : "",
        };
      }
      const amount = Number(value);
      return {
        ...current,
        initialPaymentHtg: value,
        initialPaymentUsd: value && rate && Number.isFinite(amount) ? (amount / rate).toFixed(4) : "",
      };
    });
  };

  const updatePaymentAmount = (currency: "usd" | "htg", value: string) => {
    setPaymentForm((current) => {
      if (!current || !receiptToView) return current;
      const rate = Number(receiptToView.exchange_rate ?? 0);
      if (currency === "usd") {
        const amount = Number(value);
        return {
          ...current,
          amountUsd: value,
          amountHtg: value && rate && Number.isFinite(amount) ? (amount * rate).toFixed(2) : "",
        };
      }
      const amount = Number(value);
      return {
        ...current,
        amountHtg: value,
        amountUsd: value && rate && Number.isFinite(amount) ? (amount / rate).toFixed(4) : "",
      };
    });
  };

  const openReceiptForm = () => {
    setReceiptError("");
    setStudentSearch("");
    setReceiptForm({
      serviceId: services[0] ? String(services[0].id) : "",
      studentMode: "registered",
      studentId: "",
      externalName: "",
      externalFaculty: "",
      externalYear: "",
      discount: "0",
      initialPaymentCurrency: "usd",
      initialPaymentUsd: "0",
      initialPaymentHtg: "0",
      confirmExternal: false,
    });
  };

  const openRepriseForm = () => {
    setRepriseError("");
    setRepriseStudentSearch("");
    setMatiereSearch("");
    setRepriseForm({ studentId: "", matieres: [] });
  };

  const saveExchangeRate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const rate = Number(exchangeRateDraft);
    if (exchangeRateDraft.trim() === "" || !Number.isFinite(rate) || rate <= 0) {
      setExchangeRateError("Saisissez un taux supérieur à zéro.");
      return;
    }

    setSavingExchangeRate(true);
    setExchangeRateError("");
    const { error } = await supabase
      .from("services_divers_exchange_rate")
      .upsert({ id: 1, htg_per_usd: rate }, { onConflict: "id" });
    setSavingExchangeRate(false);
    if (error) {
      setExchangeRateError(`Impossible d’enregistrer le taux : ${error.message}`);
      return;
    }
    setExchangeRate(rate);
    setEditingExchangeRate(false);
    setNotice("Taux de change enregistré. Les tarifs existants ne sont pas modifiés automatiquement.");
  };

  const saveReprisePrice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const price = Number(reprisePriceDraft);
    if (reprisePriceDraft.trim() === "" || !Number.isFinite(price) || price <= 0) {
      setReprisePriceError("Saisissez un tarif supérieur à zéro.");
      return;
    }

    setSavingReprisePrice(true);
    setReprisePriceError("");
    const { error } = await supabase
      .from("reprise_service")
      .upsert({ id: 1, price }, { onConflict: "id" });
    setSavingReprisePrice(false);
    if (error) {
      setReprisePriceError(`Impossible d’enregistrer le tarif : ${error.message}`);
      return;
    }
    setReprisePrice(price);
    setEditingReprisePrice(false);
    setNotice("Tarif de reprise enregistré.");
  };

  const saveRepriseReceipt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !repriseForm ||
      !selectedRepriseStudent?.faculty ||
      !selectedRepriseStudent.study_year ||
      !reprisePrice ||
      repriseForm.matieres.length === 0
    ) {
      setRepriseError("Choisissez un étudiant et au moins une matière, et configurez le tarif de reprise.");
      return;
    }

    const matieres = [...new Set(repriseForm.matieres.map((matiere) => matiere.trim()).filter(Boolean))];
    if (matieres.length !== repriseForm.matieres.length || matieres.some((matiere) => !repriseSubjects.includes(matiere))) {
      setRepriseError("Une ou plusieurs matières sélectionnées ne sont plus disponibles dans le catalogue.");
      return;
    }

    setSavingReprise(true);
    setRepriseError("");
    const rpcName = repriseForm.receiptId ? "update_reprise_receipt" : "create_reprise_receipt";
    const rpcArgs = repriseForm.receiptId
      ? {
          p_receipt_id: repriseForm.receiptId,
          p_student_id: selectedRepriseStudent.id,
          p_student_name: getStudentName(selectedRepriseStudent),
          p_faculty: selectedRepriseStudent.faculty,
          p_study_year: selectedRepriseStudent.study_year,
          p_subjects: matieres,
          p_unit_price: reprisePrice,
        }
      : {
          p_student_id: selectedRepriseStudent.id,
          p_student_name: getStudentName(selectedRepriseStudent),
          p_faculty: selectedRepriseStudent.faculty,
          p_study_year: selectedRepriseStudent.study_year,
          p_subjects: matieres,
          p_unit_price: reprisePrice,
        };
    const { data: receiptIdResult, error } = await supabase.rpc(rpcName, rpcArgs);
    setSavingReprise(false);

    if (error) {
      setRepriseError(`Impossible d’enregistrer le reçu de reprise : ${error.message}`);
      return;
    }
    const receiptId = Number(receiptIdResult);
    if (!Number.isSafeInteger(receiptId) || receiptId <= 0) {
      setRepriseError("Le reçu de reprise a été enregistré, mais la base n’a pas renvoyé un identifiant valide.");
      return;
    }
    const { data, error: receiptError } = await supabase
      .from("reprise_receipt")
      .select("id, created_at, student_id, student_name, faculty, study_year, matiere, amount, insert_by")
      .eq("id", receiptId)
      .single();
    if (receiptError || !data) {
      setRepriseError(`Reçu enregistré, mais impossible de le charger : ${receiptError?.message ?? "données absentes"}`);
      await refreshData();
      return;
    }

    const receipt = data as RepriseReceipt;
    const { data: { user } } = await supabase.auth.getUser();
    let cashierName = receipt.insert_by ?? "Utilisateur";
    if (user?.id) {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) {
        setNotice(`Reçu enregistré, mais le nom de l’émetteur n’a pas pu être chargé : ${profileError.message}`);
      } else {
        cashierName = profile?.full_name ?? cashierName;
      }
    }

    setRepriseForm(null);
    setNotice(repriseForm.receiptId ? `Reçu de reprise n° ${receipt.id} modifié.` : `Reçu de reprise n° ${receipt.id} enregistré.`);
    await Promise.all([refreshData(), openRepriseReceiptDetails({ ...receipt, cashier_name: cashierName })]);
  };

  const loadRepriseReceiptItems = async (receiptId: number) => {
    setRepriseItemsLoading(true);
    setRepriseItemsError("");
    const { data, error } = await supabase
      .from("reprise_receipt_items")
      .select("id, receipt_id, matiere, amount")
      .eq("receipt_id", receiptId)
      .order("id");
    setRepriseItemsLoading(false);
    if (error) {
      setRepriseItemsError(`Impossible de charger les matières du reçu : ${error.message}`);
      return null;
    }
    const items = (data ?? []) as RepriseReceiptItem[];
    setRepriseReceiptItems(items);
    return items;
  };

  const openRepriseReceiptDetails = async (receipt: RepriseReceipt) => {
    setRepriseReceiptToView(receipt);
    setRepriseReceiptItems([]);
    setRepriseItemsError("");
    return loadRepriseReceiptItems(receipt.id);
  };

  const openEditRepriseReceipt = () => {
    if (userRole !== "admin" || !repriseReceiptToView || repriseItemsLoading || repriseItemsError) return;
    setRepriseError("");
    setRepriseStudentSearch("");
    setMatiereSearch("");
    setRepriseForm({
      receiptId: repriseReceiptToView.id,
      studentId: String(repriseReceiptToView.student_id),
      matieres: repriseReceiptItems.map((item) => item.matiere),
    });
    setRepriseReceiptToView(null);
  };

  const saveService = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor) return;
    const name = editor.services.trim();
    const dualCurrency = isDualCurrencyService(name);
    const price = Number(editor.price);
    const priceUsd = Number(editor.priceUsd);
    const priceHtg = Number(editor.priceHtg);
    if (!name) {
      setEditorError("Saisissez un nom de service.");
      return;
    }
    const serviceRate = Number(editor.exchangeRate ?? exchangeRate ?? 0);
    if (dualCurrency && (!serviceRate || !Number.isFinite(priceUsd) || !Number.isFinite(priceHtg) || priceUsd <= 0 || priceHtg <= 0)) {
      setEditorError("Configurez le taux de change puis saisissez un tarif valide en USD ou HTG.");
      return;
    }
    if (!dualCurrency && (editor.price.trim() === "" || !Number.isFinite(price) || price < 0)) {
      setEditorError("Saisissez un tarif valide (zéro ou plus).");
      return;
    }

    setSavingService(true);
    setEditorError("");
    try {
      const values = dualCurrency
        ? {
            services: name,
            price: priceHtg,
            price_usd: priceUsd,
            price_htg: priceHtg,
            exchange_rate: serviceRate,
            out_student: editor.out_student,
          }
        : {
            services: name,
            price,
            price_usd: null,
            price_htg: null,
            exchange_rate: null,
            out_student: editor.out_student,
          };
      const result = editor.id
        ? await supabase.from("services_divers").update(values).eq("id", editor.id).select("id")
        : await supabase.from("services_divers").insert(values).select("id");
      if (result.error) throw result.error;
      if (!result.data?.length) throw new Error("Le service n’a pas été enregistré. Vérifiez vos permissions.");
      setEditor(null);
      setNotice(editor.id ? "Service modifié." : "Service ajouté.");
      await refreshData();
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : "Impossible d’enregistrer le service.");
    } finally {
      setSavingService(false);
    }
  };

  const deleteService = async () => {
    if (!serviceToDelete) return;
    setDeletingService(true);
    setDeleteError("");
    const { data, error } = await supabase
      .from("services_divers")
      .delete()
      .eq("id", serviceToDelete.id)
      .select("id");
    setDeletingService(false);
    if (error) {
      setDeleteError(error.message);
      return;
    }
    if (!data?.length) {
      setDeleteError("Le service n’a pas été supprimé. Il a peut-être déjà été retiré ou vous n’avez pas les droits.");
      return;
    }
    setServiceToDelete(null);
    setNotice("Service supprimé.");
    await refreshData();
  };

  const deleteServiceReceipt = async () => {
    if (!receiptToDelete || userRole !== "admin") return;
    setDeletingReceipt(true);
    setReceiptDeleteError("");
    const { data, error } = await supabase
      .from("services_receipt")
      .delete()
      .eq("id", receiptToDelete.id)
      .select("id");
    setDeletingReceipt(false);
    if (error) {
      setReceiptDeleteError(`Impossible de supprimer le reçu : ${error.message}`);
      return;
    }
    if (!data?.length) {
      setReceiptDeleteError("Le reçu n’a pas été supprimé. Vérifiez vos droits ou actualisez la liste.");
      return;
    }
    setReceiptToDelete(null);
    if (receiptToView?.id === receiptToDelete.id) setReceiptToView(null);
    setNotice(`Reçu n° ${receiptToDelete.id} supprimé.`);
    await refreshData();
  };

  const deleteRepriseReceipt = async () => {
    if (!repriseReceiptToDelete || userRole !== "admin") return;
    setDeletingRepriseReceipt(true);
    setRepriseDeleteError("");
    const { data, error } = await supabase
      .from("reprise_receipt")
      .delete()
      .eq("id", repriseReceiptToDelete.id)
      .select("id");
    setDeletingRepriseReceipt(false);
    if (error) {
      setRepriseDeleteError(`Impossible de supprimer le reçu de reprise : ${error.message}`);
      return;
    }
    if (!data?.length) {
      setRepriseDeleteError("Le reçu n’a pas été supprimé. Vérifiez vos droits ou actualisez la liste.");
      return;
    }
    setRepriseReceiptToDelete(null);
    if (repriseReceiptToView?.id === repriseReceiptToDelete.id) setRepriseReceiptToView(null);
    setNotice(`Reçu de reprise n° ${repriseReceiptToDelete.id} supprimé.`);
    await refreshData();
  };

  const saveReceipt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!receiptForm || !selectedService) {
      setReceiptError("Sélectionnez un service.");
      return;
    }

    const discount = Number(receiptForm.discount);
    if (receiptForm.discount.trim() === "" || !Number.isFinite(discount) || discount < 0 || discount > selectedPrice) {
      setReceiptError("La réduction doit être comprise entre 0 et le tarif du service.");
      return;
    }

    let studentId: number | null = null;
    let studentName = "";
    let faculty = "";
    let studyYear: number | null = null;

    if (receiptForm.studentMode === "registered") {
      if (!selectedStudent) {
        setReceiptError("Sélectionnez un étudiant déjà enregistré dans la base de données.");
        return;
      }
      studentId = selectedStudent.id;
      studentName = getStudentName(selectedStudent);
      faculty = selectedStudent.faculty ?? "";
      studyYear = selectedStudent.study_year;
    } else {
      if (!selectedService.out_student) {
        setReceiptError("Ce service n’est pas disponible pour les personnes externes.");
        return;
      }
      if (!receiptForm.externalName.trim() || !receiptForm.externalFaculty.trim()) {
        setReceiptError("Saisissez le nom et la faculté de l’étudiant externe.");
        return;
      }
      if (!receiptForm.confirmExternal) {
        setReceiptError("Confirmez que cette personne ne figure pas dans la base de données des étudiants.");
        return;
      }
      const parsedYear = receiptForm.externalYear.trim() ? Number(receiptForm.externalYear) : null;
      if (parsedYear !== null && (!Number.isFinite(parsedYear) || parsedYear <= 0)) {
        setReceiptError("Saisissez une année d’études valide.");
        return;
      }
      studentName = receiptForm.externalName.trim();
      faculty = receiptForm.externalFaculty.trim();
      studyYear = parsedYear;
    }

    if (selectedIsDualCurrency && (!selectedExchangeRate || selectedPriceUsd <= 0 || selectedPriceHtg <= 0)) {
      setReceiptError("Configurez un tarif en USD et HTG pour ce service avant d’émettre le reçu.");
      return;
    }

    const discountUsd = selectedIsDualCurrency
      ? Number((discount / selectedExchangeRate).toFixed(2))
      : null;
    const netAmountHtg = Number((selectedPriceHtg - discount).toFixed(2));
    const netAmountUsd = selectedIsDualCurrency
      ? Number((selectedPriceUsd - (discountUsd ?? 0)).toFixed(2))
      : null;
    const initialPaymentUsd = selectedIsDualCurrency ? Number(receiptForm.initialPaymentUsd) : 0;
    const initialPaymentHtg = selectedIsDualCurrency ? Number(receiptForm.initialPaymentHtg) : 0;

    if (selectedIsDualCurrency) {
      if (
        !Number.isFinite(initialPaymentUsd) ||
        !Number.isFinite(initialPaymentHtg) ||
        initialPaymentUsd < 0 ||
        initialPaymentHtg < 0 ||
        Math.abs(initialPaymentUsd * selectedExchangeRate - initialPaymentHtg) > Math.max(0.02, selectedExchangeRate * 0.00005 + 0.005)
      ) {
        setReceiptError("Saisissez un paiement initial valide en USD ou en HTG.");
        return;
      }
      if (initialPaymentUsd > (netAmountUsd ?? 0) || initialPaymentHtg > netAmountHtg) {
        setReceiptError("Le paiement initial ne peut pas dépasser le montant net à payer.");
        return;
      }
    }

    setSavingReceipt(true);
    setReceiptError("");
    const { data: receiptIdResult, error } = await supabase.rpc("create_services_divers_receipt", {
      p_student_id: studentId,
      p_student_name: studentName,
      p_faculty: faculty,
      p_study_year: studyYear,
      p_amount: selectedIsDualCurrency ? netAmountHtg : Number((selectedPrice - discount).toFixed(2)),
      p_discount: Number(discount.toFixed(2)),
      p_amount_usd: netAmountUsd,
      p_amount_htg: selectedIsDualCurrency ? netAmountHtg : null,
      p_discount_usd: discountUsd,
      p_discount_htg: selectedIsDualCurrency ? Number(discount.toFixed(2)) : null,
      p_exchange_rate: selectedIsDualCurrency ? selectedExchangeRate : null,
      p_service_name: selectedService.services,
      p_initial_payment_usd: initialPaymentUsd,
      p_initial_payment_htg: initialPaymentHtg,
      p_initial_payment_currency: receiptForm.initialPaymentCurrency,
    });
    setSavingReceipt(false);

    if (error) {
      setReceiptError(`Impossible d’enregistrer le reçu : ${error.message}`);
      return;
    }
    const receiptId = Number(receiptIdResult);
    if (!Number.isSafeInteger(receiptId) || receiptId <= 0) {
      setReceiptError("Le reçu a été enregistré, mais la base de données n’a pas renvoyé un identifiant valide.");
      return;
    }

    const { data: receiptData, error: receiptLoadError } = await supabase
      .from("services_receipt")
      .select(SERVICES_RECEIPT_SELECT)
      .eq("id", receiptId)
      .single();
    if (receiptLoadError || !receiptData) {
      setReceiptError(`Reçu n° ${receiptId} enregistré, mais impossible de le charger : ${receiptLoadError?.message ?? "données absentes"}`);
      await refreshData();
      return;
    }

    const receipt = receiptData as ServicesReceipt;
    const { data: { user } } = await supabase.auth.getUser();
    let cashierName = receipt.insert_by ?? "Utilisateur";
    if (user?.id) {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) {
        setNotice(`Reçu enregistré, mais le nom de l’émetteur n’a pas pu être chargé : ${profileError.message}`);
      } else {
        cashierName = profile?.full_name ?? cashierName;
      }
    }
    setReceiptForm(null);
    openReceiptDetails({ ...receipt, cashier_name: cashierName });
    setNotice(`Reçu n° ${receipt.id} enregistré.`);
    await refreshData();
  };

  const loadReceiptPayments = async (receiptId: number) => {
    setReceiptPaymentsLoading(true);
    setReceiptPaymentsError("");
    const { data, error } = await supabase
      .from("services_receipt_payments")
      .select("id, created_at, receipt_id, amount_usd, amount_htg, exchange_rate, payment_currency, insert_by")
      .eq("receipt_id", receiptId)
      .order("created_at");
    setReceiptPaymentsLoading(false);
    if (error) {
      setReceiptPaymentsError(`Impossible de charger l’historique des paiements : ${error.message}`);
      return;
    }
    setReceiptPayments((data ?? []) as ServicesReceiptPayment[]);
  };

  const openReceiptDetails = (receipt: ServicesReceipt) => {
    setReceiptToView(receipt);
    setReceiptPayments([]);
    setReceiptPaymentsError("");
    setPaymentForm(null);
    setPaymentError("");
    if (receipt.amount_usd !== null && receipt.amount_htg !== null) {
      void loadReceiptPayments(receipt.id);
    }
  };

  const openPaymentForm = () => {
    if (!receiptToView || receiptToView.payment_status === "paid") return;
    setPaymentForm({ receiptId: receiptToView.id, currency: "usd", amountUsd: "", amountHtg: "" });
    setPaymentError("");
  };

  const savePayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!receiptToView || !paymentForm || paymentForm.receiptId !== receiptToView.id) return;
    const amountUsd = Number(paymentForm.amountUsd);
    const amountHtg = Number(paymentForm.amountHtg);
    const rate = Number(receiptToView.exchange_rate ?? 0);
    if (
      !paymentForm.amountUsd.trim() ||
      !paymentForm.amountHtg.trim() ||
      !Number.isFinite(amountUsd) ||
      !Number.isFinite(amountHtg) ||
      amountUsd < 0 ||
      amountHtg < 0 ||
      (amountUsd === 0 && amountHtg === 0) ||
      rate <= 0 ||
      Math.abs(amountUsd * rate - amountHtg) > Math.max(0.02, rate * 0.00005 + 0.005)
    ) {
      setPaymentError("Saisissez un paiement positif et cohérent avec le taux du reçu.");
      return;
    }
    if (
      amountUsd > Number(receiptToView.balance_usd ?? 0) ||
      amountHtg > Number(receiptToView.balance_htg ?? 0)
    ) {
      setPaymentError("Le paiement ne peut pas dépasser le solde restant.");
      return;
    }

    setSavingPayment(true);
    setPaymentError("");
    const { data, error } = await supabase.rpc("record_services_divers_payment", {
      p_receipt_id: receiptToView.id,
      p_amount_usd: amountUsd,
      p_amount_htg: amountHtg,
      p_payment_currency: paymentForm.currency,
    });
    if (error) {
      setSavingPayment(false);
      setPaymentError(`Impossible d’enregistrer le paiement : ${error.message}`);
      return;
    }
    const updatedId = Number(data);
    if (updatedId !== receiptToView.id) {
      setSavingPayment(false);
      setPaymentError("Le paiement a été enregistré, mais le reçu mis à jour n’a pas été renvoyé correctement.");
      return;
    }
    const { data: updatedData, error: updatedError } = await supabase
      .from("services_receipt")
      .select(SERVICES_RECEIPT_SELECT)
      .eq("id", receiptToView.id)
      .single();
    if (updatedError || !updatedData) {
      setSavingPayment(false);
      setPaymentError(`Paiement enregistré, mais impossible de recharger le reçu : ${updatedError?.message ?? "données absentes"}`);
      await refreshData();
      return;
    }

    const updatedReceipt = {
      ...(updatedData as ServicesReceipt),
      cashier_name: receiptToView.cashier_name,
    };
    setReceiptToView(updatedReceipt);
    setPaymentForm(null);
    setSavingPayment(false);
    setNotice(`Paiement enregistré pour le reçu n° ${updatedReceipt.id}.`);
    await Promise.all([loadReceiptPayments(updatedReceipt.id), refreshData()]);
  };

  const printReceipt = (receipt: ServicesReceipt, payments: ServicesReceiptPayment[] = []) => {
    const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character] ?? character);
    const printWindow = window.open("", "_blank", "width=600,height=700");
    if (!printWindow) {
      setNotice("Autorisez les fenêtres contextuelles pour imprimer le reçu.");
      return;
    }

    const discount = Number(receipt.discount ?? 0);
    const netAmount = Number(receipt.amount ?? 0);
    const subtotal = netAmount + discount;
    const hasDualCurrency = receipt.amount_usd !== null && receipt.amount_htg !== null;
    const receiptAmounts = hasDualCurrency
      ? `<tr><td>${escapeHtml(receipt.service_name || "Service")}</td><td class="right">${formatAmount(Number(receipt.amount_htg) + Number(receipt.discount_htg ?? 0))} HTG<br>${formatAmount(Number(receipt.amount_usd) + Number(receipt.discount_usd ?? 0))} USD</td></tr>
        <tr><td>Réduction</td><td class="right">− ${formatAmount(receipt.discount_htg)} HTG<br>− ${formatAmount(receipt.discount_usd)} USD</td></tr>
        <tr class="total"><td>Total net</td><td class="right">${formatAmount(receipt.amount_htg)} HTG<br>${formatAmount(receipt.amount_usd)} USD</td></tr>
        <tr><td>Déjà payé</td><td class="right">${formatAmount(receipt.paid_htg)} HTG<br>${formatAmount(receipt.paid_usd)} USD</td></tr>
        <tr><td>Solde restant — ${escapeHtml(getPaymentStatusLabel(receipt.payment_status))}</td><td class="right">${formatAmount(receipt.balance_htg)} HTG<br>${formatAmount(receipt.balance_usd)} USD</td></tr>`
      : `<tr><td>${escapeHtml(receipt.service_name || "Service")}</td><td class="right">${formatAmount(subtotal)} HT</td></tr>
        <tr><td>Réduction</td><td class="right">− ${formatAmount(discount)} HT</td></tr>
        <tr class="total"><td>Total net</td><td class="right">${formatAmount(netAmount)} HT</td></tr>`;
    const paymentRows = payments.map((payment) => {
      const currency = payment.payment_currency;
      const received = currency === "usd"
        ? `${formatAmount(payment.amount_usd)} USD`
        : currency === "htg"
          ? `${formatAmount(payment.amount_htg)} HTG`
          : `${formatAmount(payment.amount_usd)} USD / ${formatAmount(payment.amount_htg)} HTG`;
      const equivalent = currency === "usd"
        ? `${formatAmount(payment.amount_htg)} HTG`
        : currency === "htg"
          ? `${formatAmount(payment.amount_usd)} USD`
          : "Devise non enregistrée";
      const tenderLabel = currency === "usd" ? "Dollars (USD)" : currency === "htg" ? "Gourdes (HTG)" : "Non précisée";
      return `<tr><td>${escapeHtml(tenderLabel)}</td><td>${escapeHtml(received)}</td><td>${escapeHtml(equivalent)}</td><td>${escapeHtml(formatDate(payment.created_at))}</td></tr>`;
    }).join("");
    const priceText = hasDualCurrency
      ? `${formatAmount(receipt.amount_htg)} HTG / ${formatAmount(receipt.amount_usd)} USD`
      : `${formatAmount(netAmount)} HT`;
    const balanceText = hasDualCurrency
      ? `${formatAmount(receipt.balance_htg)} HTG / ${formatAmount(receipt.balance_usd)} USD`
      : "0.00 HT";
    printWindow.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Reçu n° ${escapeHtml(receipt.id)}</title>${receiptPrintStyles}</head><body>
      <div class="logo-section"><img src="${window.location.origin}/image/h.png" alt="UDEI Logo" class="logo"></div>
      <div class="info contact-info">
      <div><div>#5 Village Zao, Maïs Gâté 13 (Bloc Gérald bataille) Port-au-Prince HAITI</div>
      <div>+(509) 40 03 4090 / +(509) 48809772</div></div></div>
      <div class="info">
        <div style="font-size:140%"><strong>Étudiant:</strong> ${escapeHtml(receipt.student_name || "Non renseigné")}</div>
        <div><strong>Faculté:</strong> ${escapeHtml(receipt.faculty || "—")}</div>
        <div><strong>Année:</strong> ${escapeHtml(receipt.study_year || "—")}</div>
        <div><strong>Prix net:</strong> ${escapeHtml(priceText)}</div>
        <div><strong>Solde:</strong> ${escapeHtml(balanceText)}</div>
        <div><strong>Date:</strong> ${escapeHtml(formatDate(receipt.created_at))}</div>
      </div>
      <div class="center"><h4>Reçu — Services divers · N° ${escapeHtml(receipt.id)}</h4></div>
      <table class="payment-table"><thead><tr><th>Service / détail</th><th class="right">Montant</th></tr></thead><tbody>${receiptAmounts}</tbody></table>
      ${hasDualCurrency ? `<h4>Historique des versements</h4><table class="payment-table"><thead><tr><th>Devise reçue</th><th>Montant reçu</th><th>Équivalent</th><th>Date</th></tr></thead><tbody>${paymentRows || '<tr><td colspan="4">Aucun versement enregistré</td></tr>'}</tbody></table>` : ""}
      <footer><div><strong>N.B:</strong> le montant n'est pas remboursable en aucun cas</div><div class="right"><strong>Émis par:</strong> ${escapeHtml(receipt.cashier_name || receipt.insert_by || "—")}</div></footer>
      <script>window.addEventListener("load",()=>window.print())</script></body></html>`);
    printWindow.document.close();
  };

  const printRepriseReceipt = (receipt: RepriseReceipt, items: RepriseReceiptItem[]) => {
    const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character] ?? character);
    const printWindow = window.open("", "_blank", "width=600,height=700");
    if (!printWindow) {
      setNotice("Autorisez les fenêtres contextuelles pour imprimer le reçu.");
      return;
    }

    const receiptSubjects = items.length > 0
      ? items
      : [{
          id: 1,
          receipt_id: receipt.id,
          matiere: receipt.matiere,
          amount: receipt.amount,
        }];
    const subjectRows = receiptSubjects.map((item) =>
      `<tr><td>${escapeHtml(item.matiere)}</td><td class="right">${formatAmount(item.amount)} HT</td></tr>`
    ).join("");
    printWindow.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Reçu de reprise n° ${escapeHtml(receipt.id)}</title>${receiptPrintStyles}</head><body>
      <div class="logo-section"><img src="${window.location.origin}/image/h.png" alt="UDEI Logo" class="logo"></div>
      <div class="info contact-info">
      <div><div>#5 Village Zao, Maïs Gâté 13 (Bloc Gérald bataille) Port-au-Prince HAITI</div>
      <div>+(509) 40 03 4090 / +(509) 48809772</div></div></div>
      <div class="info">
        <div style="font-size:140%"><strong>Étudiant:</strong> ${escapeHtml(receipt.student_name)}</div>
        <div><strong>Faculté:</strong> ${escapeHtml(receipt.faculty)}</div>
        <div><strong>Année:</strong> ${escapeHtml(receipt.study_year)}</div>
        <div><strong>Nombre de matières:</strong> ${receiptSubjects.length}</div>
        <div><strong>Prix:</strong> ${formatAmount(receipt.amount)} HT</div>
        <div><strong>Date:</strong> ${escapeHtml(formatDate(receipt.created_at))}</div>
      </div>
      <div class="center"><h4>Reçu — Reprise · N° ${escapeHtml(receipt.id)}</h4></div>
      <table class="payment-table"><thead><tr><th>Matière</th><th class="right">Prix</th></tr></thead><tbody>${subjectRows}<tr class="total"><td>Total (${receiptSubjects.length} matière(s))</td><td class="right">${formatAmount(receipt.amount)} HT</td></tr></tbody></table>
      <footer><div><strong>N.B:</strong> le montant n'est pas remboursable en aucun cas</div><div><strong>Émis par:</strong> ${escapeHtml(receipt.cashier_name || receipt.insert_by || "—")}</div></footer>
      <script>window.addEventListener("load",()=>window.print())</script></body></html>`);
    printWindow.document.close();
  };

  const reportAmountText = (row: ServicesReportRow) =>
    row.amountUsd !== null && row.amountHtg !== null
      ? `${formatAmount(row.amountUsd)} USD / ${formatAmount(row.amountHtg)} HTG`
      : `${formatAmount(row.amount)} HT`;
  const reportDiscountText = (row: ServicesReportRow) =>
    row.discountUsd !== null && row.discountHtg !== null
      ? `${formatAmount(row.discountUsd)} USD / ${formatAmount(row.discountHtg)} HTG`
      : `${formatAmount(row.discount)} HT`;
  const reportBalanceText = (row: ServicesReportRow) =>
    row.balanceUsd !== null && row.balanceHtg !== null
      ? `${formatAmount(row.balanceUsd)} USD / ${formatAmount(row.balanceHtg)} HTG`
      : `${formatAmount(row.balance)} HT`;
  const reportPaymentCurrencyText = (payment: ServicesReportPayment) =>
    payment.payment_currency === "usd" ? "Dollars (USD)" :
      payment.payment_currency === "htg" ? "Gourdes (HTG)" : "Devise non précisée";
  const reportPaymentAmountText = (payment: ServicesReportPayment) =>
    payment.payment_currency === "usd"
      ? `${formatAmount(payment.amount_usd)} USD`
      : payment.payment_currency === "htg"
        ? `${formatAmount(payment.amount_htg)} HTG`
        : `${formatAmount(payment.amount_usd)} USD / ${formatAmount(payment.amount_htg)} HTG`;
  const reportPaymentEquivalentText = (payment: ServicesReportPayment) =>
    payment.payment_currency === "usd"
      ? `${formatAmount(payment.amount_htg)} HTG`
      : payment.payment_currency === "htg"
        ? `${formatAmount(payment.amount_usd)} USD`
        : "Indisponible";
  const reportFileName = `rapport-services-${reportPeriod}-${reportFilenamePeriod}`;

  const exportReportExcel = () => {
    try {
      const workbook = XLSX.utils.book_new();
      const summary = XLSX.utils.aoa_to_sheet([
        ["Rapport des services divers et reprises", ""],
        ["Période", `${reportPeriodLabel} : ${reportPeriodText}`],
        ["Type", reportTypeLabel],
        ["Service / matière", reportActivityFilter || "Tous"],
        ["Note", "Les totaux en USD/HTG suivent la devise choisie et la date du versement; les détails répertorient les reçus émis pendant la période."],
        ["Nombre de reçus", filteredReportRows.length],
        ["Total reçu en Gourdes (HTG)", reportTotalHtg],
        ["Total reçu en dollars américains (USD)", reportTotalUsd],
        ["Solde restant HT / HTG", reportBalanceHtg],
        ["Solde restant USD", reportBalanceUsd],
        ["Versements sans devise enregistrée", reportPaymentsWithoutCurrency],
        ["Réductions HT / HTG", reportTotalDiscountHtg],
        ["Réductions USD", reportTotalDiscountUsd],
      ]);
      XLSX.utils.book_append_sheet(workbook, summary, "Synthèse");
      const details = XLSX.utils.json_to_sheet(filteredReportRows.map((row) => ({
        Date: formatDate(row.createdAt),
        Reçu: row.id,
        Catégorie: row.type,
        Étudiant: row.student,
        Faculté: row.faculty,
        "Année d’études": row.studyYear,
        "Service / matière": row.activity,
        "Montant net HT": row.amountUsd === null ? row.amount : "",
        "Montant net USD": row.amountUsd ?? "",
        "Montant net HTG": row.amountHtg ?? "",
        "Solde HT": row.balanceUsd === null ? row.balance : "",
        "Solde USD": row.balanceUsd ?? "",
        "Solde HTG": row.balanceHtg ?? "",
        "Statut du paiement": getPaymentStatusLabel(row.paymentStatus),
        "Réduction HT": row.discountUsd === null ? row.discount : "",
        "Réduction USD": row.discountUsd ?? "",
        "Réduction HTG": row.discountHtg ?? "",
        "Émis par": row.cashier,
      })));
      XLSX.utils.book_append_sheet(workbook, details, "Détails");
      const repriseSubjects = XLSX.utils.json_to_sheet(filteredReportRepriseItems.map((item) => ({
        Date: formatDate(item.created_at),
        Reçu: item.receipt_id,
        Étudiant: item.student_name,
        Faculté: item.faculty,
        "Année d’études": item.study_year,
        Matière: item.matiere,
        "Prix de la matière (HT)": item.amount,
        "Total du reçu (HT)": repriseReceiptTotals.get(item.receipt_id) ?? "",
        "Émis par": item.cashier,
      })));
      XLSX.utils.book_append_sheet(workbook, repriseSubjects, "Matières reprise");
      const payments = XLSX.utils.json_to_sheet(filteredReportPayments.map((payment) => ({
        Date: formatDate(payment.created_at),
        Reçu: payment.receipt_id,
        Service: payment.service_name || "Service non renseigné",
        "Devise reçue": reportPaymentCurrencyText(payment),
        "Montant reçu": payment.payment_currency === "usd"
          ? Number(payment.amount_usd)
          : payment.payment_currency === "htg"
            ? Number(payment.amount_htg)
            : "",
        "Montant reçu USD": payment.payment_currency === "usd" ? Number(payment.amount_usd) : "",
        "Montant reçu HTG": payment.payment_currency === "htg" ? Number(payment.amount_htg) : "",
        "Équivalent reçu": reportPaymentEquivalentText(payment),
        "Équivalent USD": payment.payment_currency === "htg" ? Number(payment.amount_usd) : "",
        "Équivalent HTG": payment.payment_currency === "usd" ? Number(payment.amount_htg) : "",
      })));
      XLSX.utils.book_append_sheet(workbook, payments, "Versements");
      XLSX.writeFile(workbook, `${reportFileName}.xlsx`);
    } catch (error) {
      setReportError(error instanceof Error ? error.message : "Impossible de créer le fichier Excel.");
    }
  };

  const exportReportPdf = () => {
    try {
      const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const widths = [25, 13, 20, 32, 24, 14, 39, 42, 34, 30];
      const columns = [
        "Date", "Reçu", "Catégorie", "Étudiant", "Faculté", "Année",
        "Service / matière", "Encaissé / solde", "Réduction", "Émis par",
      ].map((label, index) => ({ label, x: 12 + widths.slice(0, index).reduce((sum, width) => sum + width, 0), width: widths[index] }));
      let y = 12;

      const drawPageHeading = () => {
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(13);
        pdf.text("Rapport des services divers et reprises", 12, y);
        y += 6;
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(8);
        pdf.text("#5 Village Zao, Maïs Gâté 13 (Bloc Gérald bataille) Port-au-Prince HAITI", 12, y);
        y += 4;
        pdf.text("+(509) 40 03 4090 / +(509) 48 80 9772", 12, y);
        y += 5;
        pdf.text(`${reportPeriodLabel} : ${reportPeriodText} | ${reportTypeLabel} | Service/matière : ${reportActivityFilter || "Tous"}`, 12, y);
        y += 4;
        pdf.text("Totaux selon la devise choisie et la date de versement; détails selon la date d’émission des reçus.", 12, y);
        y += 4;
        pdf.text(`Reçus : ${filteredReportRows.length} | Reçu : ${formatAmount(reportTotalHtg)} HT/HTG + ${formatAmount(reportTotalUsd)} USD | Solde : ${formatAmount(reportBalanceHtg)} HT/HTG + ${formatAmount(reportBalanceUsd)} USD | Sans devise : ${reportPaymentsWithoutCurrency}`, 12, y);
        y += 7;
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(7);
        pdf.setFillColor(240, 244, 248);
        pdf.rect(12, y - 4, pageWidth - 24, 7, "F");
        columns.forEach((column) => pdf.text(column.label, column.x + 1, y));
        y += 5;
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(6.5);
      };

      drawPageHeading();
      filteredReportRows.forEach((row) => {
        const values = [
          formatDate(row.createdAt),
          `#${row.id}`,
          row.type,
          row.student,
          row.faculty,
          row.studyYear,
          row.activity,
          `${reportAmountText(row)} | Solde : ${reportBalanceText(row)} | ${getPaymentStatusLabel(row.paymentStatus)}`,
          reportDiscountText(row),
          row.cashier,
        ];
        const wrapped = values.map((value, index) => pdf.splitTextToSize(value, columns[index].width - 2) as string[]);
        const rowHeight = Math.max(...wrapped.map((lines) => lines.length), 1) * 3.2 + 3;
        if (y + rowHeight > pageHeight - 10) {
          pdf.addPage();
          y = 12;
          drawPageHeading();
        }
        wrapped.forEach((lines, index) => pdf.text(lines, columns[index].x + 1, y));
        y += rowHeight;
        pdf.setDrawColor(226, 232, 240);
        pdf.line(12, y - 1.5, pageWidth - 12, y - 1.5);
      });
      if (filteredReportPayments.length > 0) {
        const paymentWidths = [36, 20, 68, 35, 50, 60];
        const paymentColumns = [
          "Date", "Reçu", "Service", "Devise reçue", "Montant reçu", "Équivalent",
        ].map((label, index) => ({
          label,
          x: 12 + paymentWidths.slice(0, index).reduce((sum, width) => sum + width, 0),
          width: paymentWidths[index],
        }));
        let paymentY = 12;
        const drawPaymentHeading = () => {
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(11);
          pdf.text("Versements reçus par devise", 12, paymentY);
          paymentY += 5;
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(8);
          pdf.text(
            `Total reçu en Gourdes : ${formatAmount(reportTotalHtg)} HTG | Total reçu en dollars : ${formatAmount(reportTotalUsd)} USD`,
            12,
            paymentY
          );
          paymentY += 7;
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(7);
          pdf.setFillColor(240, 244, 248);
          pdf.rect(12, paymentY - 4, pageWidth - 24, 7, "F");
          paymentColumns.forEach((column) => pdf.text(column.label, column.x + 1, paymentY));
          paymentY += 5;
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(6.5);
        };

        pdf.addPage();
        drawPaymentHeading();
        filteredReportPayments.forEach((payment) => {
          const values = [
            formatDate(payment.created_at),
            `#${payment.receipt_id}`,
            payment.service_name || "Service non renseigné",
            reportPaymentCurrencyText(payment),
            reportPaymentAmountText(payment),
            reportPaymentEquivalentText(payment),
          ];
          const wrapped = values.map((value, index) =>
            pdf.splitTextToSize(value, paymentColumns[index].width - 2) as string[]
          );
          const rowHeight = Math.max(...wrapped.map((lines) => lines.length), 1) * 3.2 + 3;
          if (paymentY + rowHeight > pageHeight - 10) {
            pdf.addPage();
            paymentY = 12;
            drawPaymentHeading();
          }
          wrapped.forEach((lines, index) => pdf.text(lines, paymentColumns[index].x + 1, paymentY));
          paymentY += rowHeight;
          pdf.setDrawColor(226, 232, 240);
          pdf.line(12, paymentY - 1.5, pageWidth - 12, paymentY - 1.5);
        });
      }
      if (filteredReportRepriseItems.length > 0) {
        const subjectWidths = [22, 13, 38, 28, 16, 55, 25, 25, 29];
        const subjectColumns = [
          "Date", "Reçu", "Étudiant", "Faculté", "Année", "Matière",
          "Prix matière (HT)", "Total reçu (HT)", "Émis par",
        ].map((label, index) => ({
          label,
          x: 12 + subjectWidths.slice(0, index).reduce((sum, width) => sum + width, 0),
          width: subjectWidths[index],
        }));
        let subjectY = 12;
        const drawSubjectHeading = () => {
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(11);
          pdf.text("Détail des matières des reçus de reprise", 12, subjectY);
          subjectY += 6;
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(7);
          pdf.setFillColor(240, 244, 248);
          pdf.rect(12, subjectY - 4, pageWidth - 24, 7, "F");
          subjectColumns.forEach((column) => pdf.text(column.label, column.x + 1, subjectY));
          subjectY += 5;
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(6.5);
        };

        pdf.addPage();
        drawSubjectHeading();
        filteredReportRepriseItems.forEach((item) => {
          const receiptTotal = repriseReceiptTotals.get(item.receipt_id) ?? item.amount;
          const values = [
            formatDate(item.created_at),
            `#${item.receipt_id}`,
            item.student_name,
            item.faculty,
            item.study_year,
            item.matiere,
            `${formatAmount(item.amount)} HT`,
            `${formatAmount(receiptTotal)} HT`,
            item.cashier,
          ];
          const wrapped = values.map((value, index) =>
            pdf.splitTextToSize(value, subjectColumns[index].width - 2) as string[]
          );
          const rowHeight = Math.max(...wrapped.map((lines) => lines.length), 1) * 3.2 + 3;
          if (subjectY + rowHeight > pageHeight - 10) {
            pdf.addPage();
            subjectY = 12;
            drawSubjectHeading();
          }
          wrapped.forEach((lines, index) => pdf.text(lines, subjectColumns[index].x + 1, subjectY));
          subjectY += rowHeight;
          pdf.setDrawColor(226, 232, 240);
          pdf.line(12, subjectY - 1.5, pageWidth - 12, subjectY - 1.5);
        });
      }
      pdf.save(`${reportFileName}.pdf`);
    } catch (error) {
      setReportError(error instanceof Error ? error.message : "Impossible de créer le fichier PDF.");
    }
  };

  const printReport = () => {
    const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character] ?? character);
    const rows = filteredReportRows.map((row) => `<tr>
      <td>${escapeHtml(formatDate(row.createdAt))}</td><td>#${row.id}</td><td>${escapeHtml(row.type)}</td>
      <td>${escapeHtml(row.student)}</td><td>${escapeHtml(row.faculty)}</td><td>${escapeHtml(row.studyYear)}</td>
      <td>${escapeHtml(row.activity)}</td><td class="number">${escapeHtml(reportAmountText(row))}</td>
      <td class="number">${escapeHtml(reportBalanceText(row))}</td><td>${escapeHtml(getPaymentStatusLabel(row.paymentStatus))}</td>
      <td class="number">${escapeHtml(reportDiscountText(row))}</td><td>${escapeHtml(row.cashier)}</td></tr>`).join("");
    const paymentRows = filteredReportPayments.map((payment) => `<tr>
      <td>${escapeHtml(formatDate(payment.created_at))}</td><td>#${payment.receipt_id}</td>
      <td>${escapeHtml(payment.service_name || "Service non renseigné")}</td>
      <td>${escapeHtml(reportPaymentCurrencyText(payment))}</td>
      <td class="number">${escapeHtml(reportPaymentAmountText(payment))}</td>
      <td class="number">${escapeHtml(reportPaymentEquivalentText(payment))}</td></tr>`).join("");
    const repriseSubjectRows = filteredReportRepriseItems.map((item) => `<tr>
      <td>${escapeHtml(formatDate(item.created_at))}</td><td>#${item.receipt_id}</td>
      <td>${escapeHtml(item.student_name)}</td><td>${escapeHtml(item.faculty)}</td>
      <td>${escapeHtml(item.study_year)}</td><td>${escapeHtml(item.matiere)}</td>
      <td class="number">${formatAmount(item.amount)} HT</td>
      <td class="number">${formatAmount(repriseReceiptTotals.get(item.receipt_id) ?? item.amount)} HT</td>
      <td>${escapeHtml(item.cashier)}</td></tr>`).join("");
    const printWindow = window.open("", "_blank", "width=1200,height=800");
    if (!printWindow) {
      setReportError("Autorisez les fenêtres contextuelles pour imprimer le rapport.");
      return;
    }

    printWindow.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(reportFileName)}</title>
      <style>body{font:11px Arial,sans-serif;color:#172033;margin:24px}header{text-align:center;border-bottom:1px solid #cbd5e1;padding-bottom:12px;margin-bottom:16px}
      header img{height:64px;object-fit:contain}.contact{font-size:10px;line-height:1.5;margin-top:6px}h1{font-size:20px;margin:10px 0}
      .summary{margin:12px 0;padding:10px;background:#f1f5f9}table{width:100%;border-collapse:collapse;font-size:9px}
      th{background:#e2e8f0;text-align:left}th,td{border:1px solid #cbd5e1;padding:6px;vertical-align:top}.number{text-align:right;white-space:nowrap}
      tbody tr:nth-child(even){background:#f8fafc}@page{size:landscape;margin:10mm}@media print{body{margin:0}thead{display:table-header-group}tr{break-inside:avoid}}</style></head>
      <body><header><img src="${window.location.origin}/image/h.png" alt="UDEI">
      <div class="contact">#5 Village Zao, Maïs Gâté 13 (Bloc Gérald bataille) Port-au-Prince HAITI<br>+(509) 40 03 4090 / +(509) 48 80 9772</div>
      <h1>Rapport des services divers et reprises</h1><p>${escapeHtml(reportPeriodLabel)} : ${escapeHtml(reportPeriodText)}</p>
      <p>${escapeHtml(reportTypeLabel)} | Service/matière : ${escapeHtml(reportActivityFilter || "Tous")}</p></header>
      <div class="summary">Totaux par devise selon la date du versement; détails de reçus selon leur date d’émission.<br>
      Reçus : ${filteredReportRows.length} | Total reçu en Gourdes (HT/HTG) : ${formatAmount(reportTotalHtg)} | Total reçu en dollars (USD) : ${formatAmount(reportTotalUsd)} | Solde HT/HTG : ${formatAmount(reportBalanceHtg)} | Solde USD : ${formatAmount(reportBalanceUsd)} | Versements sans devise : ${reportPaymentsWithoutCurrency} | Réductions HT/HTG : ${formatAmount(reportTotalDiscountHtg)} | Réductions USD : ${formatAmount(reportTotalDiscountUsd)}</div>
      <table><thead><tr><th>Date</th><th>Reçu</th><th>Catégorie</th><th>Étudiant</th><th>Faculté</th><th>Année</th><th>Service / matière</th><th>Encaissé</th><th>Solde</th><th>Statut</th><th>Réduction</th><th>Émis par</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="12">Aucun reçu pour cette période.</td></tr>'}</tbody></table>
      <h2>Versements reçus par devise</h2>
      <table><thead><tr><th>Date du versement</th><th>Reçu</th><th>Service</th><th>Devise reçue</th><th>Montant reçu</th><th>Équivalent</th></tr></thead>
      <tbody>${paymentRows || '<tr><td colspan="6">Aucun versement dans cette période.</td></tr>'}</tbody></table>
      <h2>Détail des matières des reçus de reprise</h2>
      <table><thead><tr><th>Date</th><th>Reçu</th><th>Étudiant</th><th>Faculté</th><th>Année</th><th>Matière</th><th>Prix matière</th><th>Total reçu</th><th>Émis par</th></tr></thead>
      <tbody>${repriseSubjectRows || '<tr><td colspan="9">Aucune matière de reprise pour cette période.</td></tr>'}</tbody></table>
      <script>window.addEventListener("load",()=>window.print())</script></body></html>`);
    printWindow.document.close();
  };

  return (
    <section className="mx-auto max-w-7xl space-y-6 px-3 py-5 sm:px-6 sm:py-8">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Administration</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">Services divers</h1>
          <p className="mt-2 text-sm text-slate-600">Gérez les tarifs et émettez les reçus de services.</p>
        </div>
        {(activeTab === "receipts" || activeTab === "reprise") && (
          <button
            type="button"
            onClick={activeTab === "reprise" ? openRepriseForm : openReceiptForm}
            disabled={loading || (activeTab === "reprise" ? reprisePrice === null : services.length === 0)}
            className="min-h-11 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {activeTab === "reprise" ? "Nouveau reçu de reprise" : "Nouveau reçu"}
          </button>
        )}
      </header>

      <div role="tablist" aria-label="Services divers" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:grid-cols-4">
        {([{ id: "services", label: "Services et tarifs" }, { id: "receipts", label: "Reçus" }, { id: "reprise", label: "Reprise" }, { id: "reports", label: "Rapports" }] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-11 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === tab.id ? "bg-white text-emerald-900 shadow-sm" : "text-slate-600 hover:bg-white/70"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {notice && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Fermer le message" className="font-bold">×</button>
        </div>
      )}
      {loadError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p>Impossible de charger les données : {loadError}</p>
          <button type="button" onClick={() => void refreshData()} className="mt-2 font-semibold underline">Réessayer</button>
        </div>
      )}
      {roleLoadError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{roleLoadError} La suppression des reçus est désactivée.</p>}

      {activeTab === "services" ? (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-200 bg-emerald-50/70 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div>
              <p className="text-sm font-semibold text-slate-900">Taux de change</p>
              <p className="mt-1 text-sm text-slate-600">
                {exchangeRate ? `1 USD = ${formatAmount(exchangeRate)} HTG` : "Configurez le taux HTG par dollar pour calculer les tarifs."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setExchangeRateDraft(exchangeRate === null ? "" : String(exchangeRate));
                setExchangeRateError("");
                setEditingExchangeRate(true);
              }}
              className="min-h-11 rounded-lg border border-emerald-200 bg-white px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              {exchangeRate === null ? "Configurer le taux" : "Modifier le taux"}
            </button>
          </div>
          <div className="flex flex-col gap-4 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <h2 className="font-semibold text-slate-900">Catalogue des services</h2>
              <p className="mt-1 text-sm text-slate-500">{services.length} service(s) configuré(s)</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="search"
                aria-label="Rechercher un service"
                placeholder="Rechercher…"
                value={serviceSearch}
                onChange={(event) => setServiceSearch(event.target.value)}
                className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
              />
              <button
                type="button"
                onClick={() => { setEditorError(""); setEditor({ services: "", price: "", priceUsd: "", priceHtg: "", exchangeRate, out_student: false }); }}
                className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Ajouter un service
              </button>
            </div>
          </div>

          {loading ? (
            <p role="status" className="p-6 text-sm text-slate-500">Chargement…</p>
          ) : visibleServices.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">Aucun service à afficher.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[38rem] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Service</th>
                    <th className="px-5 py-3 text-right">Tarif</th>
                    <th className="px-5 py-3">Étudiants externes</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleServices.map((service) => (
                    <tr key={service.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-4 font-medium text-slate-900">{service.services}</td>
                      <td className="px-5 py-4 text-right font-semibold text-slate-800">
                        {isDualCurrencyService(service.services) ? (
                          <><span className="block">{getServicePriceUsd(service, exchangeRate) === null ? "Tarif à configurer" : `${formatAmount(getServicePriceUsd(service, exchangeRate))} USD`}</span><span className="mt-1 block text-xs font-normal text-slate-500">{Number(service.price_htg ?? service.price ?? 0) <= 0 ? "—" : `${formatAmount(service.price_htg ?? service.price)} HTG`}</span></>
                        ) : `${formatAmount(service.price)} HT`}
                      </td>
                      <td className="px-5 py-4">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${service.out_student ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                          {service.out_student ? "Autorisé" : "Non autorisé"}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditorError("");
                              const serviceName = service.services ?? "";
                              const priceHtg = service.price_htg ?? service.price;
                              const serviceRate = Number(service.exchange_rate ?? exchangeRate ?? 0) || null;
                              setEditor({
                                id: service.id,
                                services: serviceName,
                                price: String(service.price ?? ""),
                                priceUsd: String(service.price_usd ?? (serviceRate && isDualCurrencyService(serviceName) ? Number(priceHtg) / serviceRate : "")),
                                priceHtg: String(priceHtg ?? ""),
                                exchangeRate: serviceRate,
                                out_student: Boolean(service.out_student),
                              });
                            }}
                            className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Modifier
                          </button>
                          <button
                            type="button"
                            onClick={() => { setDeleteError(""); setServiceToDelete(service); }}
                            className="min-h-10 rounded-lg border border-red-200 px-3 text-sm font-medium text-red-700 hover:bg-red-50"
                          >
                            Supprimer
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : activeTab === "receipts" ? (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <h2 className="font-semibold text-slate-900">Reçus des services divers</h2>
              <p className="mt-1 text-sm text-slate-500">Les 100 reçus les plus récents</p>
            </div>
            <input
              type="search"
              aria-label="Rechercher un reçu"
              placeholder="Étudiant, service, faculté…"
              value={receiptSearch}
              onChange={(event) => setReceiptSearch(event.target.value)}
              className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
            />
          </div>
          {loading ? (
            <p role="status" className="p-6 text-sm text-slate-500">Chargement…</p>
          ) : visibleReceipts.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">Aucun reçu trouvé.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[54rem] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">N° / Date</th>
                    <th className="px-5 py-3">Étudiant / Faculté</th>
                    <th className="px-5 py-3">Service</th>
                    <th className="px-5 py-3 text-right">Payé / Solde</th>
                    <th className="px-5 py-3">Statut</th>
                    <th className="px-5 py-3">Émis par</th>
                    <th className="px-5 py-3 text-right">Reçu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleReceipts.map((receipt) => (
                    <tr key={receipt.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-4"><span className="font-semibold text-slate-900">#{receipt.id}</span><span className="mt-1 block text-xs text-slate-500">{formatDate(receipt.created_at)}</span></td>
                      <td className="px-5 py-4"><span className="font-medium text-slate-900">{receipt.student_name || "Nom non renseigné"}</span><span className="mt-1 block text-xs text-slate-500">{receipt.faculty || "Faculté non renseignée"} · Année {receipt.study_year || "—"}</span></td>
                      <td className="px-5 py-4 text-slate-700">{receipt.service_name || "Service non renseigné"}</td>
                      <td className="px-5 py-4 text-right font-semibold text-slate-900">
                        {receipt.amount_usd !== null && receipt.amount_usd !== undefined && receipt.amount_htg !== null && receipt.amount_htg !== undefined ? (
                          <><span className="block">{formatAmount(receipt.paid_usd)} / {formatAmount(receipt.balance_usd)} USD</span><span className="mt-1 block text-xs font-normal text-slate-500">{formatAmount(receipt.paid_htg)} / {formatAmount(receipt.balance_htg)} HTG</span></>
                        ) : `${formatAmount(receipt.amount)} HT`}
                      </td>
                      <td className="px-5 py-4">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${receipt.payment_status === "paid" || !receipt.amount_usd ? "bg-emerald-100 text-emerald-800" : receipt.payment_status === "partial" ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"}`}>
                          {getPaymentStatusLabel(receipt.payment_status)}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-slate-600">{receipt.cashier_name || "—"}</td>
                      <td className="px-5 py-4 text-right">
                        <button type="button" onClick={() => openReceiptDetails(receipt)} className="min-h-10 rounded-lg border border-emerald-200 px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">Voir</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : activeTab === "reprise" ? (
        <section className="space-y-5">
          <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Tarif unique</p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">Prix de reprise</h2>
              <p className="mt-1 text-sm text-slate-500">Le même tarif s’applique à toutes les matières.</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xl font-bold text-slate-900">{reprisePrice === null ? "Tarif non configuré" : `${formatAmount(reprisePrice)} HT`}</span>
              <button
                type="button"
                onClick={() => {
                  setReprisePriceDraft(reprisePrice === null ? "" : String(reprisePrice));
                  setReprisePriceError("");
                  setEditingReprisePrice(true);
                }}
                className="min-h-11 rounded-lg border border-emerald-200 px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
              >
                {reprisePrice === null ? "Configurer le prix" : "Modifier le prix"}
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div>
                <h2 className="font-semibold text-slate-900">Reçus de reprise</h2>
                <p className="mt-1 text-sm text-slate-500">Les 100 reçus les plus récents</p>
              </div>
              <input
                type="search"
                aria-label="Rechercher un reçu de reprise"
                placeholder="Nom, faculté ou matière…"
                value={repriseSearch}
                onChange={(event) => setRepriseSearch(event.target.value)}
                className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
              />
            </div>
            {loading ? (
              <p role="status" className="p-6 text-sm text-slate-500">Chargement…</p>
            ) : visibleRepriseReceipts.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">Aucun reçu de reprise trouvé.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[52rem] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3">N° / Date</th>
                      <th className="px-5 py-3">Étudiant</th>
                      <th className="px-5 py-3">Matière</th>
                      <th className="px-5 py-3">Faculté / Année</th>
                      <th className="px-5 py-3 text-right">Prix</th>
                      <th className="px-5 py-3">Émis par</th>
                      <th className="px-5 py-3 text-right">Reçu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleRepriseReceipts.map((receipt) => (
                      <tr key={receipt.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-4"><span className="font-semibold text-slate-900">#{receipt.id}</span><span className="mt-1 block text-xs text-slate-500">{formatDate(receipt.created_at)}</span></td>
                        <td className="px-5 py-4 font-medium text-slate-900">{receipt.student_name}</td>
                        <td className="px-5 py-4 text-slate-700">{receipt.matiere}</td>
                        <td className="px-5 py-4 text-slate-600">{receipt.faculty} · Année {receipt.study_year}</td>
                        <td className="px-5 py-4 text-right font-semibold text-slate-900">{formatAmount(receipt.amount)} HT</td>
                        <td className="px-5 py-4 text-slate-600">{receipt.cashier_name || "—"}</td>
                        <td className="px-5 py-4 text-right"><button type="button" onClick={() => void openRepriseReceiptDetails(receipt)} className="min-h-10 rounded-lg border border-emerald-200 px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">Voir</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      ) : (
        <section className="space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Rapport des services divers et reprises</h2>
                <p className="mt-1 text-sm text-slate-500">Les totaux USD/HTG suivent la devise choisie et la date de chaque versement. Le tableau liste les reçus émis pendant la période.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={printReport} disabled={reportLoading || Boolean(reportError)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Imprimer</button>
                <button type="button" onClick={exportReportPdf} disabled={reportLoading || Boolean(reportError)} className="min-h-11 rounded-lg border border-emerald-200 px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50">Exporter PDF</button>
                <button type="button" onClick={exportReportExcel} disabled={reportLoading || Boolean(reportError)} className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">Exporter Excel</button>
              </div>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-sm font-medium text-slate-700">
                Période
                <select value={reportPeriod} onChange={(event) => setReportPeriod(event.target.value as ServicesReportPeriod)} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3">
                  <option value="day">Jour</option>
                  <option value="week">Semaine</option>
                  <option value="month">Mois</option>
                  <option value="custom">Intervalle</option>
                </select>
              </label>
              {reportPeriod !== "custom" ? (
                <label className="space-y-1 text-sm font-medium text-slate-700">
                  {reportPeriod === "month" ? "Mois" : "Date"}
                  <input
                    type={reportPeriod === "month" ? "month" : "date"}
                    value={reportPeriod === "month" ? reportDate.slice(0, 7) : reportDate}
                    onChange={(event) => setReportDate(reportPeriod === "month" ? `${event.target.value}-01` : event.target.value)}
                    className="min-h-11 w-full rounded-lg border border-slate-300 px-3"
                  />
                </label>
              ) : (
                <>
                  <label className="space-y-1 text-sm font-medium text-slate-700">Date de début<input type="date" value={reportStartDate} onChange={(event) => setReportStartDate(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 px-3" /></label>
                  <label className="space-y-1 text-sm font-medium text-slate-700">Date de fin<input type="date" value={reportEndDate} onChange={(event) => setReportEndDate(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 px-3" /></label>
                </>
              )}
              <label className="space-y-1 text-sm font-medium text-slate-700">
                Catégorie
                <select value={reportTypeFilter} onChange={(event) => setReportTypeFilter(event.target.value as "all" | "services" | "reprise")} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3">
                  <option value="all">Toutes</option>
                  <option value="services">Services divers</option>
                  <option value="reprise">Reprises</option>
                </select>
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-700 sm:col-span-2 lg:col-span-1">
                Service / matière
                <select value={reportActivityFilter} onChange={(event) => setReportActivityFilter(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3">
                  <option value="">Tous</option>
                  {reportActivities.map((activity) => <option key={activity} value={activity}>{activity}</option>)}
                </select>
              </label>
            </div>
          </div>

          {reportError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{reportError}</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-sm text-slate-500">Reçus</p><p className="mt-1 text-2xl font-bold text-slate-900">{filteredReportRows.length}</p></div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-sm text-slate-500">Total reçu en Gourdes (HTG)</p><p className="mt-1 text-xl font-bold text-slate-900">{formatAmount(reportTotalHtg)}</p></div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-sm text-slate-500">Total reçu en dollars (USD)</p><p className="mt-1 text-xl font-bold text-slate-900">{formatAmount(reportTotalUsd)}</p></div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-sm text-amber-800">Solde restant HT / HTG</p><p className="mt-1 text-xl font-bold text-amber-900">{formatAmount(reportBalanceHtg)}</p></div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-sm text-amber-800">Solde restant USD</p><p className="mt-1 text-xl font-bold text-amber-900">{formatAmount(reportBalanceUsd)}</p></div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-sm text-slate-500">Période</p><p className="mt-1 font-semibold text-slate-900">{reportPeriodText}</p></div>
          </div>
          {reportPaymentsWithoutCurrency > 0 && (
            <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {reportPaymentsWithoutCurrency} ancien(s) versement(s) n’ont pas de devise enregistrée et ne sont pas inclus dans les totaux USD/HTG.
            </p>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            {reportLoading ? (
              <p role="status" className="p-6 text-sm text-slate-500">Chargement du rapport…</p>
            ) : filteredReportRows.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">Aucun reçu pour cette période et ces filtres.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[75rem] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Date</th><th className="px-4 py-3">Reçu</th><th className="px-4 py-3">Catégorie</th>
                      <th className="px-4 py-3">Étudiant</th><th className="px-4 py-3">Faculté</th><th className="px-4 py-3">Année</th>
                      <th className="px-4 py-3">Service / matière</th><th className="px-4 py-3 text-right">Encaissé</th>
                      <th className="px-4 py-3 text-right">Solde</th><th className="px-4 py-3">Statut</th>
                      <th className="px-4 py-3 text-right">Réduction</th><th className="px-4 py-3">Émis par</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredReportRows.map((row) => (
                      <tr key={`${row.type}-${row.id}`} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(row.createdAt)}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">#{row.id}</td>
                        <td className="px-4 py-3">{row.type}</td><td className="px-4 py-3 font-medium">{row.student}</td>
                        <td className="px-4 py-3">{row.faculty}</td><td className="px-4 py-3">{row.studyYear}</td>
                        <td className="px-4 py-3">{row.activity}</td><td className="px-4 py-3 text-right font-semibold">{reportAmountText(row)}</td>
                        <td className="px-4 py-3 text-right">{reportBalanceText(row)}</td>
                        <td className="px-4 py-3">{getPaymentStatusLabel(row.paymentStatus)}</td>
                        <td className="px-4 py-3 text-right">{reportDiscountText(row)}</td><td className="px-4 py-3">{row.cashier}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 p-4 sm:p-5">
              <h3 className="font-semibold text-slate-900">Détail des matières des reçus de reprise</h3>
              <p className="mt-1 text-sm text-slate-500">Une ligne par matière, avec son prix et le total du reçu.</p>
            </div>
            {reportLoading ? (
              <p role="status" className="p-6 text-sm text-slate-500">Chargement des matières…</p>
            ) : filteredReportRepriseItems.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">Aucune matière de reprise pour cette période et ces filtres.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[68rem] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Date</th><th className="px-4 py-3">Reçu</th>
                      <th className="px-4 py-3">Étudiant</th><th className="px-4 py-3">Faculté / année</th>
                      <th className="px-4 py-3">Matière</th><th className="px-4 py-3 text-right">Prix matière</th>
                      <th className="px-4 py-3 text-right">Total reçu</th><th className="px-4 py-3">Émis par</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredReportRepriseItems.map((item, index) => (
                      <tr key={`${item.receipt_id}-${item.matiere}-${index}`} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(item.created_at)}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">#{item.receipt_id}</td>
                        <td className="px-4 py-3 font-medium">{item.student_name}</td>
                        <td className="px-4 py-3">{item.faculty} · {item.study_year}</td>
                        <td className="px-4 py-3">{item.matiere}</td>
                        <td className="px-4 py-3 text-right font-semibold">{formatAmount(item.amount)} HT</td>
                        <td className="px-4 py-3 text-right">{formatAmount(repriseReceiptTotals.get(item.receipt_id) ?? item.amount)} HT</td>
                        <td className="px-4 py-3">{item.cashier}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 p-4 sm:p-5">
              <h3 className="font-semibold text-slate-900">Versements reçus par devise</h3>
              <p className="mt-1 text-sm text-slate-500">Chaque versement est compté dans sa devise d’origine; l’équivalent est indiqué séparément.</p>
            </div>
            {reportLoading ? (
              <p role="status" className="p-6 text-sm text-slate-500">Chargement des versements…</p>
            ) : filteredReportPayments.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">Aucun versement de service pour cette période et ces filtres.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[52rem] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Date</th><th className="px-4 py-3">Reçu</th>
                      <th className="px-4 py-3">Service</th><th className="px-4 py-3">Devise reçue</th>
                      <th className="px-4 py-3 text-right">Montant reçu</th><th className="px-4 py-3 text-right">Équivalent</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredReportPayments.map((payment) => (
                      <tr key={`${payment.receipt_id}-${payment.id}`} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(payment.created_at)}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">#{payment.receipt_id}</td>
                        <td className="px-4 py-3">{payment.service_name || "Service non renseigné"}</td>
                        <td className="px-4 py-3">{reportPaymentCurrencyText(payment)}</td>
                        <td className="px-4 py-3 text-right font-semibold">{reportPaymentAmountText(payment)}</td>
                        <td className="px-4 py-3 text-right">{reportPaymentEquivalentText(payment)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </section>
      )}

      {editor && (
        <Modal title={editor.id ? "Modifier un service" : "Ajouter un service"} onClose={() => setEditor(null)}>
          <form onSubmit={(event) => void saveService(event)} className="space-y-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Catalogue</p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">{editor.id ? "Modifier le service" : "Nouveau service"}</h2>
            </div>
            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              Nom du service
              <input autoFocus required value={editor.services} onChange={(event) => setEditor({ ...editor, services: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" />
            </label>
            {isDualCurrencyService(editor.services) ? (
              <div className="space-y-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-4">
                <p className="text-sm font-semibold text-slate-800">Tarif en deux devises</p>
                <p className="text-xs text-slate-600">
                  {(exchangeRate ?? editor.exchangeRate) ? `Taux : 1 USD = ${formatAmount(exchangeRate ?? editor.exchangeRate)} HTG. La saisie dans l’un des champs calcule l’autre.` : "Configurez d’abord le taux de change."}
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-sm font-medium text-slate-700">
                    Tarif USD
                    <input required type="number" min="0.01" step="0.01" value={editor.priceUsd} onChange={(event) => updateDualPrice("usd", event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3" />
                  </label>
                  <label className="block space-y-1.5 text-sm font-medium text-slate-700">
                    Tarif HTG (Gourdes)
                    <input required type="number" min="0.01" step="0.01" value={editor.priceHtg} onChange={(event) => updateDualPrice("htg", event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3" />
                  </label>
                </div>
              </div>
            ) : (
              <label className="block space-y-1.5 text-sm font-medium text-slate-700">
                Tarif (HT)
                <input required type="number" min="0" step="0.01" value={editor.price} onChange={(event) => setEditor({ ...editor, price: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" />
              </label>
            )}
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm text-slate-700">
              <input type="checkbox" checked={editor.out_student} onChange={(event) => setEditor({ ...editor, out_student: event.target.checked })} className="mt-0.5 size-4 accent-emerald-700" />
              <span><span className="block font-semibold text-slate-900">Autoriser les personnes externes</span><span className="mt-1 block text-slate-500">Une confirmation sera demandée à chaque reçu externe.</span></span>
            </label>
            {editorError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{editorError}</p>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setEditor(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">Annuler</button>
              <button type="submit" disabled={savingService} className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{savingService ? "Enregistrement…" : "Enregistrer"}</button>
            </div>
          </form>
        </Modal>
      )}

      {receiptToDelete && (
        <Modal title="Confirmer la suppression du reçu" onClose={() => !deletingReceipt && setReceiptToDelete(null)}>
          <h2 className="text-xl font-bold text-slate-900">Supprimer le reçu n° {receiptToDelete.id} ?</h2>
          <p className="mt-2 text-sm text-slate-600">Cette action est définitive. L’historique des paiements associé sera également supprimé.</p>
          {receiptDeleteError && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{receiptDeleteError}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" disabled={deletingReceipt} onClick={() => setReceiptToDelete(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700">Annuler</button>
            <button type="button" disabled={deletingReceipt || userRole !== "admin"} onClick={() => void deleteServiceReceipt()} className="min-h-11 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">{deletingReceipt ? "Suppression…" : "Confirmer la suppression"}</button>
          </div>
        </Modal>
      )}

      {serviceToDelete && (
        <Modal title="Confirmer la suppression" onClose={() => !deletingService && setServiceToDelete(null)}>
          <h2 className="text-xl font-bold text-slate-900">Supprimer ce service ?</h2>
          <p className="mt-2 text-sm text-slate-600"><strong>{serviceToDelete.services}</strong> sera retiré du catalogue. Les reçus déjà émis conserveront leur libellé.</p>
          {deleteError && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{deleteError}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" disabled={deletingService} onClick={() => setServiceToDelete(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700">Annuler</button>
            <button type="button" disabled={deletingService} onClick={() => void deleteService()} className="min-h-11 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">{deletingService ? "Suppression…" : "Confirmer la suppression"}</button>
          </div>
        </Modal>
      )}
      {repriseReceiptToDelete && (
        <Modal title="Confirmer la suppression du reçu de reprise" onClose={() => !deletingRepriseReceipt && setRepriseReceiptToDelete(null)}>
          <h2 className="text-xl font-bold text-slate-900">Supprimer le reçu de reprise n° {repriseReceiptToDelete.id} ?</h2>
          <p className="mt-2 text-sm text-slate-600">Cette action est définitive.</p>
          {repriseDeleteError && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{repriseDeleteError}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" disabled={deletingRepriseReceipt} onClick={() => setRepriseReceiptToDelete(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700">Annuler</button>
            <button type="button" disabled={deletingRepriseReceipt || userRole !== "admin"} onClick={() => void deleteRepriseReceipt()} className="min-h-11 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">{deletingRepriseReceipt ? "Suppression…" : "Confirmer la suppression"}</button>
          </div>
        </Modal>
      )}

      {receiptForm && (
        <Modal title="Nouveau reçu de service" onClose={() => !savingReceipt && setReceiptForm(null)}>
          <form onSubmit={(event) => void saveReceipt(event)} className="space-y-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Nouveau reçu</p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">Paiement d’un service</h2>
            </div>
            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              Service
              <select required value={receiptForm.serviceId} onChange={(event) => setReceiptForm({ ...receiptForm, serviceId: event.target.value, studentMode: "registered", confirmExternal: false })} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3">
                <option value="">Choisir un service</option>
                {services.map((service) => <option key={service.id} value={service.id}>{isDualCurrencyService(service.services) ? `${service.services} — ${getServicePriceUsd(service, exchangeRate) === null ? "Tarif à configurer" : `${formatAmount(getServicePriceUsd(service, exchangeRate))} USD / ${formatAmount(service.price_htg ?? service.price)} HTG`}` : `${service.services} — ${formatAmount(service.price)} HT`}</option>)}
              </select>
            </label>

            <div className="rounded-xl border border-slate-200 p-4">
              <p className="text-sm font-semibold text-slate-800">Étudiant</p>
              <div className="mt-3 flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2"><input type="radio" name="student-mode" checked={receiptForm.studentMode === "registered"} onChange={() => setReceiptForm({ ...receiptForm, studentMode: "registered", confirmExternal: false })} className="accent-emerald-700" />Inscrit dans la base</label>
                {selectedService?.out_student && <label className="flex items-center gap-2"><input type="radio" name="student-mode" checked={receiptForm.studentMode === "external"} onChange={() => setReceiptForm({ ...receiptForm, studentMode: "external", studentId: "" })} className="accent-emerald-700" />Étudiant externe</label>}
              </div>

              {receiptForm.studentMode === "registered" ? (
                <div className="mt-4 space-y-3">
                  <input type="search" placeholder="Rechercher par nom ou faculté" value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" />
                  <select required value={receiptForm.studentId} onChange={(event) => setReceiptForm({ ...receiptForm, studentId: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                    <option value="">Choisir un étudiant enregistré</option>
                    {visibleStudents.map((student) => <option key={student.id} value={student.id}>{getStudentName(student)}{student.faculty ? ` — ${student.faculty}` : ""}</option>)}
                  </select>
                  {selectedStudent && <p className="text-xs text-slate-500">Faculté : {selectedStudent.faculty || "—"} · Année : {selectedStudent.study_year || "—"}</p>}
                  {students.length === 0 && <p className="text-xs text-amber-700">Aucun étudiant enregistré n’est disponible.</p>}
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  <label className="block space-y-1 text-sm text-slate-700">Nom complet<input required value={receiptForm.externalName} onChange={(event) => setReceiptForm({ ...receiptForm, externalName: event.target.value, confirmExternal: false })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3" /></label>
                  <label className="block space-y-1 text-sm text-slate-700">Faculté<input required value={receiptForm.externalFaculty} onChange={(event) => setReceiptForm({ ...receiptForm, externalFaculty: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3" /></label>
                  <label className="block space-y-1 text-sm text-slate-700">Année d’études (facultatif)<input type="number" min="1" step="1" value={receiptForm.externalYear} onChange={(event) => setReceiptForm({ ...receiptForm, externalYear: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3" /></label>
                  <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900"><input type="checkbox" checked={receiptForm.confirmExternal} onChange={(event) => setReceiptForm({ ...receiptForm, confirmExternal: event.target.checked })} className="mt-0.5 accent-amber-700" /><span>Je confirme que cette personne ne figure pas dans la base de données des étudiants.</span></label>
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 text-sm font-medium text-slate-700">
                <p>Tarif</p>
                <div className="min-h-11 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  {selectedIsDualCurrency ? (
                    <><span className="block">{formatAmount(selectedPriceUsd)} USD</span><span className="block text-xs text-slate-500">{formatAmount(selectedPriceHtg)} HTG</span></>
                  ) : `${formatAmount(selectedPrice)} HT`}
                </div>
              </div>
              <label className="block space-y-1.5 text-sm font-medium text-slate-700">
                Réduction{selectedIsDualCurrency ? " (HTG)" : ""}
                <input type="number" min="0" max={selectedPrice} step="0.01" value={receiptForm.discount} onChange={(event) => setReceiptForm({ ...receiptForm, discount: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3" />
                {selectedIsDualCurrency && selectedExchangeRate > 0 && <span className="block text-xs text-slate-500">≈ {formatAmount((Number(receiptForm.discount) || 0) / selectedExchangeRate)} USD</span>}
              </label>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm">
              <span className="font-semibold text-emerald-900">Montant net</span>
              <span className="text-right text-lg font-bold text-emerald-900">
                {selectedIsDualCurrency ? (
                  <>{formatAmount(Math.max(0, selectedPriceUsd - ((Number(receiptForm.discount) || 0) / (selectedExchangeRate || 1))))} USD<br /><span className="text-sm">{formatAmount(Math.max(0, selectedPriceHtg - (Number(receiptForm.discount) || 0)))} HTG</span></>
                ) : `${formatAmount(Math.max(0, selectedPrice - (Number(receiptForm.discount) || 0)))} HT`}
              </span>
            </div>
            {selectedIsDualCurrency && selectedExchangeRate > 0 && (
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Paiement reçu aujourd’hui (facultatif)</p>
                  <p className="mt-1 text-xs text-slate-500">Choisissez la devise du montant remis. L’équivalent sera calculé selon le taux enregistré.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-sm font-medium text-slate-700">
                    Devise reçue
                    <select value={receiptForm.initialPaymentCurrency} onChange={(event) => setReceiptForm({ ...receiptForm, initialPaymentCurrency: event.target.value as "usd" | "htg" })} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3">
                      <option value="usd">Dollars américains (USD)</option>
                      <option value="htg">Gourdes (HTG)</option>
                    </select>
                  </label>
                  <label className="block space-y-1.5 text-sm font-medium text-slate-700">
                    Montant reçu ({receiptForm.initialPaymentCurrency === "usd" ? "USD" : "HTG"})
                    <input
                      type="number"
                      min="0"
                      max={receiptForm.initialPaymentCurrency === "usd"
                        ? Math.max(0, selectedPriceUsd - ((Number(receiptForm.discount) || 0) / selectedExchangeRate))
                        : Math.max(0, selectedPriceHtg - (Number(receiptForm.discount) || 0))}
                      step={receiptForm.initialPaymentCurrency === "usd" ? "0.0001" : "0.01"}
                      value={receiptForm.initialPaymentCurrency === "usd" ? receiptForm.initialPaymentUsd : receiptForm.initialPaymentHtg}
                      onChange={(event) => updateInitialPayment(receiptForm.initialPaymentCurrency, event.target.value)}
                      className="min-h-11 w-full rounded-lg border border-slate-300 px-3"
                    />
                  </label>
                </div>
                <p className="text-sm text-slate-600">
                  Équivalent : {receiptForm.initialPaymentCurrency === "usd"
                    ? `${formatAmount(receiptForm.initialPaymentHtg)} HTG`
                    : `${formatAmount(receiptForm.initialPaymentUsd)} USD`}
                  {" "}· Taux : 1 USD = {formatAmount(selectedExchangeRate)} HTG
                </p>
                <p className="text-right text-xs text-slate-600">
                  Solde après ce paiement : {formatAmount(Math.max(0, selectedPriceUsd - ((Number(receiptForm.discount) || 0) / selectedExchangeRate) - (Number(receiptForm.initialPaymentUsd) || 0)))} USD · {formatAmount(Math.max(0, selectedPriceHtg - (Number(receiptForm.discount) || 0) - (Number(receiptForm.initialPaymentHtg) || 0)))} HTG
                </p>
              </div>
            )}
            {receiptError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{receiptError}</p>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" disabled={savingReceipt} onClick={() => setReceiptForm(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700">Annuler</button>
              <button type="submit" disabled={savingReceipt || !selectedService || (receiptForm.studentMode === "registered" && students.length === 0)} className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{savingReceipt ? "Enregistrement…" : "Enregistrer le reçu"}</button>
            </div>
          </form>
        </Modal>
      )}

      {receiptToView && (
        <Modal title={`Reçu numéro ${receiptToView.id}`} onClose={() => setReceiptToView(null)}>
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div><p className="text-xs font-bold uppercase tracking-widest text-emerald-700">UDEI · Services divers</p><h2 className="mt-1 text-xl font-bold text-slate-900">Reçu n° {receiptToView.id}</h2></div>
              <button type="button" aria-label="Fermer" onClick={() => setReceiptToView(null)} className="rounded-lg px-3 py-2 text-slate-500 hover:bg-slate-100">✕</button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Étudiant</p><p className="mt-1 font-semibold text-slate-900">{receiptToView.student_name || "Nom non renseigné"}</p><p className="mt-2 text-sm text-slate-600">{receiptToView.faculty || "Faculté non renseignée"} · Année {receiptToView.study_year || "—"}</p></div>
              <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Date / Émis par</p><p className="mt-1 text-sm font-semibold text-slate-900">{formatDate(receiptToView.created_at)}</p><p className="mt-2 text-sm text-slate-600">{receiptToView.cashier_name || receiptToView.insert_by || "—"}</p></div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4">
              {receiptToView.amount_usd !== null && receiptToView.amount_usd !== undefined && receiptToView.amount_htg !== null && receiptToView.amount_htg !== undefined ? (
                <>
                  <div className="flex justify-between gap-3 text-sm"><span className="text-slate-600">{receiptToView.service_name || "Service"}</span><span className="text-right font-semibold">{formatAmount(Number(receiptToView.amount_htg) + Number(receiptToView.discount_htg ?? 0))} HTG<br />{formatAmount(Number(receiptToView.amount_usd) + Number(receiptToView.discount_usd ?? 0))} USD</span></div>
                  <div className="mt-3 flex justify-between gap-3 text-sm"><span className="text-slate-600">Réduction</span><span className="text-right">− {formatAmount(receiptToView.discount_htg)} HTG<br />− {formatAmount(receiptToView.discount_usd)} USD</span></div>
                  <div className="mt-3 flex justify-between gap-3 border-t border-slate-200 pt-3"><span className="font-bold text-slate-900">Montant net</span><span className="text-right text-lg font-bold text-emerald-800">{formatAmount(receiptToView.amount_htg)} HTG<br />{formatAmount(receiptToView.amount_usd)} USD</span></div>
                  <div className="mt-3 flex justify-between gap-3 text-sm"><span className="text-slate-600">Déjà payé</span><span className="text-right font-semibold">{formatAmount(receiptToView.paid_htg)} HTG<br />{formatAmount(receiptToView.paid_usd)} USD</span></div>
                  <div className="mt-3 flex justify-between gap-3 text-sm"><span className="text-slate-600">Solde restant</span><span className="text-right font-semibold text-amber-800">{formatAmount(receiptToView.balance_htg)} HTG<br />{formatAmount(receiptToView.balance_usd)} USD</span></div>
                  <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-200 pt-3 text-sm"><span className="font-semibold text-slate-700">État du paiement</span><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${receiptToView.payment_status === "paid" ? "bg-emerald-100 text-emerald-800" : receiptToView.payment_status === "partial" ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"}`}>{getPaymentStatusLabel(receiptToView.payment_status)}</span></div>
                  <p className="mt-3 text-right text-xs text-slate-500">Taux enregistré : 1 USD = {formatAmount(receiptToView.exchange_rate)} HTG</p>
                </>
              ) : (
                <>
                  <div className="flex justify-between gap-3 text-sm"><span className="text-slate-600">{receiptToView.service_name || "Service"}</span><span className="font-semibold">{formatAmount(Number(receiptToView.amount ?? 0) + Number(receiptToView.discount ?? 0))} HT</span></div>
                  <div className="mt-3 flex justify-between gap-3 text-sm"><span className="text-slate-600">Réduction</span><span>− {formatAmount(receiptToView.discount)} HT</span></div>
                  <div className="mt-3 flex justify-between gap-3 border-t border-slate-200 pt-3"><span className="font-bold text-slate-900">Montant net</span><span className="text-lg font-bold text-emerald-800">{formatAmount(receiptToView.amount)} HT</span></div>
                </>
              )}
            </div>
            {receiptToView.amount_usd !== null && receiptToView.amount_htg !== null && (
              <section className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-900">Historique des paiements</h3>
                  {!paymentForm && receiptToView.payment_status !== "paid" && (
                    <button type="button" onClick={openPaymentForm} className="min-h-10 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-800">Ajouter un paiement</button>
                  )}
                </div>
                {receiptPaymentsLoading ? <p role="status" className="text-sm text-slate-500">Chargement des paiements…</p> : null}
                {receiptPaymentsError && (
                  <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-red-700">
                    <span>{receiptPaymentsError}</span>
                    <button type="button" disabled={receiptPaymentsLoading} onClick={() => void loadReceiptPayments(receiptToView.id)} className="font-semibold underline disabled:opacity-50">Réessayer</button>
                  </div>
                )}
                {!receiptPaymentsLoading && receiptPayments.length === 0 && !receiptPaymentsError && <p className="text-sm text-slate-500">Aucun paiement enregistré.</p>}
                {receiptPayments.length > 0 && (
                  <div className="divide-y divide-slate-100">
                    {receiptPayments.map((payment) => (
                      <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span className="text-slate-600">{formatDate(payment.created_at)}</span>
                        <span className="text-right font-medium text-slate-900">
                          {payment.payment_currency === "usd"
                            ? `${formatAmount(payment.amount_usd)} USD reçus (≈ ${formatAmount(payment.amount_htg)} HTG)`
                            : payment.payment_currency === "htg"
                              ? `${formatAmount(payment.amount_htg)} HTG reçues (≈ ${formatAmount(payment.amount_usd)} USD)`
                              : `${formatAmount(payment.amount_usd)} USD · ${formatAmount(payment.amount_htg)} HTG (devise non enregistrée)`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {paymentForm && (
                  <form onSubmit={(event) => void savePayment(event)} className="space-y-3 border-t border-slate-200 pt-3">
                    <p className="text-sm font-semibold text-slate-800">Nouveau paiement</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block space-y-1 text-sm text-slate-700">Devise reçue
                        <select value={paymentForm.currency} onChange={(event) => setPaymentForm({ ...paymentForm, currency: event.target.value as "usd" | "htg" })} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3">
                          <option value="usd">Dollars américains (USD)</option>
                          <option value="htg">Gourdes (HTG)</option>
                        </select>
                      </label>
                      <label className="block space-y-1 text-sm text-slate-700">Montant reçu ({paymentForm.currency === "usd" ? "USD" : "HTG"})
                        <input
                          autoFocus
                          required
                          type="number"
                          min="0"
                          max={paymentForm.currency === "usd" ? receiptToView.balance_usd ?? 0 : receiptToView.balance_htg ?? 0}
                          step={paymentForm.currency === "usd" ? "0.0001" : "0.01"}
                          value={paymentForm.currency === "usd" ? paymentForm.amountUsd : paymentForm.amountHtg}
                          onChange={(event) => updatePaymentAmount(paymentForm.currency, event.target.value)}
                          className="min-h-11 w-full rounded-lg border border-slate-300 px-3"
                        />
                      </label>
                    </div>
                    <p className="text-sm text-slate-600">
                      Équivalent : {paymentForm.currency === "usd"
                        ? `${formatAmount(paymentForm.amountHtg)} HTG`
                        : `${formatAmount(paymentForm.amountUsd)} USD`}
                      {" "}· Taux du reçu : 1 USD = {formatAmount(receiptToView.exchange_rate)} HTG
                    </p>
                    <p className="text-right text-xs text-slate-500">Solde après paiement : {formatAmount(Math.max(0, Number(receiptToView.balance_usd ?? 0) - (Number(paymentForm.amountUsd) || 0)))} USD · {formatAmount(Math.max(0, Number(receiptToView.balance_htg ?? 0) - (Number(paymentForm.amountHtg) || 0)))} HTG</p>
                    {paymentError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{paymentError}</p>}
                    <div className="flex justify-end gap-2">
                      <button type="button" disabled={savingPayment} onClick={() => setPaymentForm(null)} className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700">Annuler</button>
                      <button type="submit" disabled={savingPayment} className="min-h-10 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white disabled:opacity-50">{savingPayment ? "Enregistrement…" : "Enregistrer le paiement"}</button>
                    </div>
                  </form>
                )}
              </section>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setReceiptToView(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700">Fermer</button>
              {userRole === "admin" && <button type="button" onClick={() => { setReceiptDeleteError(""); setReceiptToDelete(receiptToView); }} className="min-h-11 rounded-lg border border-red-200 px-4 text-sm font-semibold text-red-700 hover:bg-red-50">Supprimer</button>}
              <button type="button" disabled={(receiptPaymentsLoading || Boolean(receiptPaymentsError)) && receiptToView.amount_usd !== null} onClick={() => printReceipt(receiptToView, receiptPayments)} className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                {receiptPaymentsLoading && receiptToView.amount_usd !== null ? "Chargement des versements…" : receiptPaymentsError && receiptToView.amount_usd !== null ? "Historique indisponible" : "Imprimer le reçu"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {editingExchangeRate && (
        <Modal title="Taux de change USD et HTG" onClose={() => !savingExchangeRate && setEditingExchangeRate(false)}>
          <form onSubmit={(event) => void saveExchangeRate(event)} className="space-y-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Devises</p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">Taux de change</h2>
              <p className="mt-2 text-sm text-slate-600">Indiquez le nombre de Gourdes correspondant à 1 dollar américain.</p>
            </div>
            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              HTG pour 1 USD
              <input autoFocus required type="number" min="0.01" step="0.01" value={exchangeRateDraft} onChange={(event) => setExchangeRateDraft(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" />
            </label>
            {exchangeRateError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{exchangeRateError}</p>}
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Modifier le taux ne change pas automatiquement les tarifs déjà enregistrés. Modifiez le tarif du service pour appliquer le nouveau taux.</div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" disabled={savingExchangeRate} onClick={() => setEditingExchangeRate(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700">Annuler</button>
              <button type="submit" disabled={savingExchangeRate} className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{savingExchangeRate ? "Enregistrement…" : "Enregistrer le taux"}</button>
            </div>
          </form>
        </Modal>
      )}

      {editingReprisePrice && (
        <Modal title="Tarif de reprise" onClose={() => !savingReprisePrice && setEditingReprisePrice(false)}>
          <form onSubmit={(event) => void saveReprisePrice(event)} className="space-y-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Reprise</p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">Tarif unique par matière</h2>
            </div>
            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              Prix (HT)
              <input autoFocus required type="number" min="0.01" step="0.01" value={reprisePriceDraft} onChange={(event) => setReprisePriceDraft(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" />
            </label>
            {reprisePriceError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{reprisePriceError}</p>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" disabled={savingReprisePrice} onClick={() => setEditingReprisePrice(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700">Annuler</button>
              <button type="submit" disabled={savingReprisePrice} className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{savingReprisePrice ? "Enregistrement…" : "Enregistrer le prix"}</button>
            </div>
          </form>
        </Modal>
      )}

      {repriseForm && (
        <Modal title={repriseForm.receiptId ? "Modifier le reçu de reprise" : "Nouveau reçu de reprise"} onClose={() => !savingReprise && setRepriseForm(null)}>
          <form onSubmit={(event) => void saveRepriseReceipt(event)} className="space-y-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Reprise</p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">{repriseForm.receiptId ? `Modifier le reçu n° ${repriseForm.receiptId}` : "Créer un reçu de reprise"}</h2>
            </div>
            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              Rechercher un étudiant par nom complet
              <input type="search" value={repriseStudentSearch} onChange={(event) => setRepriseStudentSearch(event.target.value)} placeholder="Nom et prénom…" className="min-h-11 w-full rounded-lg border border-slate-300 px-3" />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              Étudiant
              <select required value={repriseForm.studentId} onChange={(event) => {
                setRepriseForm({ ...repriseForm, studentId: event.target.value });
              }} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3">
                <option value="">Sélectionner un étudiant</option>
                {visibleRepriseStudents.map((student) => (
                  <option key={student.id} value={student.id}>{getStudentName(student)} — {student.faculty} — Année {student.study_year}</option>
                ))}
              </select>
            </label>
            {selectedRepriseStudent && (
              <div className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
                <p><span className="text-slate-500">Faculté :</span> <span className="font-semibold text-slate-900">{selectedRepriseStudent.faculty}</span></p>
                <p><span className="text-slate-500">Année :</span> <span className="font-semibold text-slate-900">{selectedRepriseStudent.study_year}</span></p>
              </div>
            )}
            {students.length === 0 && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Aucun étudiant n’est disponible dans la base de données.</p>}
            {students.length > 0 && visibleRepriseStudents.length === 0 && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Aucun étudiant avec une faculté et une année d’études enregistrées ne correspond à la recherche.</p>}
            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              Rechercher une matière dans le catalogue complet
              <input type="search" value={matiereSearch} onChange={(event) => setMatiereSearch(event.target.value)} placeholder="Nom de la matière…" className="min-h-11 w-full rounded-lg border border-slate-300 px-3" />
            </label>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">Matières — sélectionnez une ou plusieurs</legend>
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                {visibleRepriseSubjects.map((subject) => (
                  <label key={subject} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm text-slate-700 hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={repriseForm.matieres.includes(subject)}
                      onChange={(event) => setRepriseForm((current) => {
                        if (!current) return current;
                        const matieres = event.target.checked
                          ? [...current.matieres, subject]
                          : current.matieres.filter((matiere) => matiere !== subject);
                        return { ...current, matieres };
                      })}
                      className="size-4 accent-emerald-700"
                    />
                    {subject}
                  </label>
                ))}
                {visibleRepriseSubjects.length === 0 && <p className="p-2 text-sm text-slate-500">Aucune matière ne correspond à la recherche.</p>}
              </div>
              <p className="text-xs text-slate-500">{repriseForm.matieres.length} matière(s) sélectionnée(s)</p>
            </fieldset>
            {repriseSubjects.length === 0 && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Aucune matière n’est disponible dans le catalogue des cours.</p>}
            {repriseSubjects.length > 0 && <p className="text-xs text-slate-500">Toutes les matières du catalogue sont disponibles, quelle que soit la faculté ou l’année de l’étudiant.</p>}
            <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-4 py-3 text-sm">
              <div><span className="block font-semibold text-emerald-900">Total de reprise</span><span className="text-xs text-emerald-800">{reprisePrice === null ? "Tarif non configuré" : `${formatAmount(reprisePrice)} HT par matière`}</span></div>
              <span className="text-right text-lg font-bold text-emerald-900">{reprisePrice === null ? "—" : `${formatAmount(reprisePrice * repriseForm.matieres.length)} HT`}</span>
            </div>
            {repriseError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{repriseError}</p>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" disabled={savingReprise} onClick={() => setRepriseForm(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700">Annuler</button>
              <button type="submit" disabled={savingReprise || !reprisePrice || !selectedRepriseStudent?.faculty || !selectedRepriseStudent.study_year || repriseForm.matieres.length === 0 || (repriseForm.receiptId !== undefined && userRole !== "admin")} className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{savingReprise ? "Enregistrement…" : repriseForm.receiptId ? "Enregistrer les modifications" : "Enregistrer le reçu"}</button>
            </div>
          </form>
        </Modal>
      )}

      {repriseReceiptToView && (
        <Modal title={`Reçu de reprise numéro ${repriseReceiptToView.id}`} onClose={() => setRepriseReceiptToView(null)}>
          <div className="space-y-5">
            <div className="border-b border-slate-200 pb-4">
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">UDEI · Reprise</p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">Reçu n° {repriseReceiptToView.id}</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Étudiant</p><p className="mt-1 font-semibold text-slate-900">{repriseReceiptToView.student_name}</p><p className="mt-2 text-sm text-slate-600">{repriseReceiptToView.faculty} · Année {repriseReceiptToView.study_year}</p></div>
              <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Matières</p><p className="mt-1 font-semibold text-slate-900">{repriseReceiptItems.length > 0 ? repriseReceiptItems.map((item) => item.matiere).join(", ") : repriseReceiptToView.matiere}</p><p className="mt-2 text-sm text-slate-600">{formatDate(repriseReceiptToView.created_at)} · {repriseReceiptToView.cashier_name || repriseReceiptToView.insert_by || "—"}</p></div>
            </div>
            {repriseItemsLoading && <p role="status" className="text-sm text-slate-500">Chargement des matières…</p>}
            {repriseItemsError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-red-700"><span>{repriseItemsError}</span><button type="button" disabled={repriseItemsLoading} onClick={() => void loadRepriseReceiptItems(repriseReceiptToView.id)} className="font-semibold underline disabled:opacity-50">Réessayer</button></div>}
            {!repriseItemsLoading && !repriseItemsError && (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-slate-600"><tr><th className="px-4 py-2">Matière</th><th className="px-4 py-2 text-right">Prix</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {(repriseReceiptItems.length > 0 ? repriseReceiptItems : [{ id: -1, receipt_id: repriseReceiptToView.id, matiere: repriseReceiptToView.matiere, amount: repriseReceiptToView.amount }]).map((item) => (
                      <tr key={item.id}><td className="px-4 py-2">{item.matiere}</td><td className="px-4 py-2 text-right">{formatAmount(item.amount)} HT</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-4"><span className="font-bold text-slate-900">Prix de reprise</span><span className="text-lg font-bold text-emerald-800">{formatAmount(repriseReceiptToView.amount)} HT</span></div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setRepriseReceiptToView(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700">Fermer</button>
              {userRole === "admin" && <button type="button" onClick={() => { setRepriseDeleteError(""); setRepriseReceiptToDelete(repriseReceiptToView); }} className="min-h-11 rounded-lg border border-red-200 px-4 text-sm font-semibold text-red-700 hover:bg-red-50">Supprimer</button>}
              {userRole === "admin" && <button type="button" disabled={repriseItemsLoading || Boolean(repriseItemsError)} onClick={openEditRepriseReceipt} className="min-h-11 rounded-lg border border-amber-200 px-4 text-sm font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50">Modifier</button>}
              <button type="button" disabled={repriseItemsLoading || Boolean(repriseItemsError)} onClick={() => printRepriseReceipt(repriseReceiptToView, repriseReceiptItems)} className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{repriseItemsLoading ? "Chargement…" : "Imprimer le reçu"}</button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
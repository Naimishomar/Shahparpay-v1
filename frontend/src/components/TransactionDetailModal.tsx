import { useRef } from "react"
import html2canvas from "html2canvas-pro"
import { jsPDF } from "jspdf"
import { Download, Printer, RefreshCw } from "lucide-react"
import { toast } from "sonner"
import logo from "../assets/logo.png"
import ReceiptPrinter from "./ReceiptPrinter"
import { CopyButton } from "./animate-ui/components/buttons/copy"
import { txnRef } from "@/lib/txnRef";

/** Why the gateway ended the transaction the way it did. */
export const reasonOf = (tx: any) =>
    tx?.metadata?.gatewayMessage || tx?.metadata?.apiMessage || tx?.metadata?.message || tx?.metadata?.note || "";

/** Only the last four digits may be displayed back at an outlet. */
const maskAadhaar = (v: any) => {
    const digits = String(v ?? "").replace(/\D/g, "");
    return digits.length >= 4 ? `XXXX-XXXX-${digits.slice(-4)}` : "";
};

/** camelCase / snake_case key to a readable label. */
const labelOf = (key: string) =>
    key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

/** Metadata already shown above, or never shown to the outlet. */
const HIDDEN = new Set([
    "name", "customerName", "mobile", "bankName", "rrn", "bankRRN", "utr", "orderId", "apiProvider",
    "aadhaar", "aadhar", "aadhaarLast4", "bankBalance", "charges",
    "gatewayMessage", "apiMessage", "message", "note",
    "latitude", "longitude", "qrImageUrl", "paymentUrl",
    // Old PaySprint-era records; the ref duplicates Fp Transaction Id.
    "paysprintRef", "paysprintCallback",
]);

const statusTone = (s: string) =>
    s === "SUCCESS" ? "text-emerald-600" : /FAIL|REJECT/i.test(s) ? "text-rose-600" : "text-amber-600";

/** Full detail of one wallet transaction, shared by every report that lists them. */
const COPYABLE = new Set(["Shahparpay Transaction ID", "Provider Transaction ID", "Icchhamati Portal ID", "Order ID", "RRN"]);

const TransactionDetailModal = ({ tx, onClose, onCheckStatus, checkingStatus = false }: {
    tx: any;
    onClose: () => void;
    onCheckStatus?: (tx: any) => void;
    checkingStatus?: boolean;
}) => {
    const ref = useRef<HTMLDivElement>(null);
    if (!tx) return null;

    const m = tx.metadata || {};
    const id = txnRef(tx);
    const providerTxnId = m.providerTxnId || m.paysprintRef || m.fpTransactionId || m.operatorTxnId || m.orderId || m.apiResponse?.data?.transaction_id || m.apiResponse?.data?.txnid;
    const status = tx.status || "UNKNOWN";
    const aadhaar = maskAadhaar(m.aadhaar || m.aadhar) || (m.aadhaarLast4 ? `XXXX-XXXX-${m.aadhaarLast4}` : "");
    const rows: [string, any][] = [
        ["Shahparpay Transaction ID", tx.transactionId || tx._id],
        ["Provider Transaction ID", providerTxnId],
        ["Icchhamati Portal ID", m.icchhamatiTxnId],
        ["Order ID", m.orderId],
        ["RRN", m.rrn || m.bankRRN || m.utr],
        ["Provider", m.apiProvider],
        ["Type", tx.type?.replace(/_/g, " ")],
        ["Date & Time", new Date(tx.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })],
        ["Customer", m.name || m.customerName],
        ["Mobile", m.mobile],
        ["Aadhaar", aadhaar],
        ["Bank", m.bankName],
        ["Amount", `₹ ${tx.amount || 0}`],
        ["Charges", m.charges != null ? `₹ ${m.charges}` : null],
        ["Bank Balance", m.bankBalance != null ? `₹ ${m.bankBalance}` : null],
        ["Transaction Status", status],
        ...Object.entries(m)
            .filter(([k, v]) => !HIDDEN.has(k) && v !== "" && v != null && typeof v !== "object")
            .map(([k, v]) => [labelOf(k), String(v)] as [string, any]),
    ];
    const shown = rows.filter(([, v]) => v != null && v !== "");

    const pdf = async () => {
        const canvas = await html2canvas(ref.current!, { scale: 2, backgroundColor: "#ffffff" });
        const doc = new jsPDF({ unit: "mm", format: "a4" });
        const w = doc.internal.pageSize.getWidth() - 20;
        doc.addImage(canvas.toDataURL("image/png"), "PNG", 10, 10, w, (canvas.height * w) / canvas.width);
        return doc;
    };
    const download = async () => {
        try { (await pdf()).save(`Receipt_${id}.pdf`); } catch { toast.error("Could not download the receipt."); }
    };
    const print = async () => {
        try {
            const doc = await pdf();
            doc.autoPrint();
            window.open(doc.output("bloburl"), "_blank");
        } catch { toast.error("Could not print the receipt."); }
    };

    return (
        <ReceiptPrinter
            label="Transaction details"
            onClose={onClose}
            width="max-w-2xl"
            actions={<>
                {onCheckStatus && ["PENDING", "PROCESSING"].includes(String(status).toUpperCase()) && (
                    <button
                        onClick={() => onCheckStatus(tx)}
                        disabled={checkingStatus}
                        className="flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-100 disabled:opacity-60"
                    >
                        <RefreshCw className={`h-4 w-4 ${checkingStatus ? "animate-spin" : ""}`} />
                        {checkingStatus ? "Checking…" : "Check status"}
                    </button>
                )}
                <button onClick={print} className="flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-100"><Printer className="h-4 w-4" /> Print</button>
                <button onClick={download} className="flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-100"><Download className="h-4 w-4" /> Download PDF</button>
            </>}
        >
                    <div ref={ref} className="bg-white p-6 text-slate-800">
                        <img src={logo} alt="Shahparpay" className="mx-auto mb-6 h-auto w-64 max-w-full object-contain" />
                        <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
                            {shown.map(([k, v]) => (
                                <div key={k}>
                                    <dt className="text-sm font-semibold text-slate-900">{k}</dt>
                                    <dd className={`break-all ${COPYABLE.has(k) ? "flex items-center gap-1 " : ""}${k === "Transaction Status" ? `text-sm font-bold ${statusTone(status)}` : ["Type", "Amount", "Bank Balance"].includes(k) ? "text-base font-bold capitalize text-slate-900" : "text-sm text-slate-600"}`}>
                                        {v}
                                        {/* html2canvas skips it, so the PDF and print stay clean. */}
                                        {COPYABLE.has(k) && <CopyButton data-html2canvas-ignore content={String(v)} variant="ghost" size="xs" aria-label={`Copy ${k}`} />}
                                    </dd>
                                </div>
                            ))}
                        </dl>
                        {Array.isArray(m.ministatement) && m.ministatement.length > 0 && (
                            <div className="mt-5">
                                <p className="mb-2 text-sm font-semibold text-slate-900">Mini Statement</p>
                                <table className="w-full text-left text-xs">
                                    <tbody className="divide-y divide-slate-100">
                                        {m.ministatement.map((row: any, i: number) => (
                                            <tr key={i}>{Object.values(row).map((v, j) => <td key={j} className="p-1.5">{String(v ?? "")}</td>)}</tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                        {reasonOf(tx) && (
                            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-3">
                                <p className="text-sm font-semibold text-slate-900">Message</p>
                                <p className="text-sm text-slate-600">{reasonOf(tx)}</p>
                            </div>
                        )}
                    </div>
        </ReceiptPrinter>
    );
};

export default TransactionDetailModal;

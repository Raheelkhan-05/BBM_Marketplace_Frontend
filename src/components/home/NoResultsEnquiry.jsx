// src/components/home/NoResultsEnquiry.jsx
// Empty state of the Home feed. When a search finds nothing, offers to send an enquiry for it.
import { useNavigate } from "react-router-dom";
import { Package, Send } from "lucide-react";
import { useAuth } from "../../context/AuthContext.jsx";
import { track } from "../../lib/analytics.js";

export default function NoResultsEnquiry({ query = "", title, hint, canEnquire = true }) {
    const navigate = useNavigate();
    const { isLoggedIn } = useAuth();
    const product = query.trim();
    const showButton = canEnquire && !!product;

    const createEnquiry = () => {
        const target = `/buy?product=${encodeURIComponent(product)}`;
        track("no_result_enquiry_clicked", { query: product.toLowerCase().slice(0, 80) });
        if (isLoggedIn) navigate(target);
        else navigate("/login", { state: { from: target } });
    };

    return (
        <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <Package className="h-6 w-6 text-slate-300" />
            <p className="text-[14px] font-bold text-[#0B1116]">{title}</p>
            <p className="max-w-[280px] text-[12px] font-medium leading-snug text-[#667077]">
                {showButton ? "Send an enquiry and get prices from sellers." : hint}
            </p>
            {showButton && (
                <button
                    type="button"
                    onClick={createEnquiry}
                    className="mt-3 inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-full bg-[#1E78D6] px-5 text-[13.5px] font-extrabold text-white transition hover:bg-[#1666B8] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E78D6]/50 focus-visible:ring-offset-2"
                >
                    <Send className="h-4 w-4 shrink-0" strokeWidth={2.4} />
                    <span className="truncate">Send enquiry for “{product}”</span>
                </button>
            )}
        </div>
    );
}
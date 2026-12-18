// src/components/home/SearchNotice.jsx
// A small line above the results, only when they are not exactly what was typed.
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext.jsx";

export default function SearchNotice({ info, query }) {
    const navigate = useNavigate();
    const { effectiveLoggedIn } = useAuth();
    const product = query.trim();
    if (!product || !info || info.forQuery !== product) return null;
    if (info.type !== "partial" && info.type !== "corrected") return null; // exact, or an older server answer

    const askPrices = () => {
        const target = `/buy?product=${encodeURIComponent(product)}`;
        if (effectiveLoggedIn) navigate(target);
        else navigate("/login", { state: { from: target } });
    };

    return (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 px-3 pb-1 pt-2">
            <p className="text-[12px] font-semibold text-[#52686F]">
                {info.type === "corrected" ? `Showing results for “${info.term}”` : "Showing similar products"}
            </p>
            {info.type === "partial" && (
                <button type="button" onClick={askPrices} className="text-[12px] font-extrabold text-[#0F63B5] underline-offset-2 hover:underline">
                    Not what you need? Get prices
                </button>
            )}
        </div>
    );
}
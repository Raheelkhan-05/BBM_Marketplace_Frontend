// src/components/home/SearchNotice.jsx
// Says plainly what the results are for, whenever they are not exactly what was typed.
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext.jsx";

export default function SearchNotice({ info, query }) {
    const navigate = useNavigate();
    const { effectiveLoggedIn } = useAuth();
    const typed = query.trim();
    if (!typed || !info || info.forQuery !== typed) return null;
    if (info.type !== "partial" && info.type !== "corrected") return null; // exact, or an older server answer

    const askPrices = () => {
        const target = `/buy?product=${encodeURIComponent(typed)}`;
        if (effectiveLoggedIn) navigate(target);
        else navigate("/login", { state: { from: target } });
    };

    return (
        <div role="status" className="mx-2.5 mb-1 mt-2 rounded-xl border border-[#DCE6E9] bg-[#F2F7F8] px-3 py-2.5 sm:mx-3">
            {info.type === "corrected" ? (
                <>
                    <p className="text-[13px] font-semibold text-[#52686F]">
                        Showing results for <span className="font-extrabold text-[#08222B]">“{info.term}”</span>
                    </p>
                    <p className="mt-0.5 text-[11.5px] font-medium text-[#52686F]">You searched for “{typed}”</p>
                </>
            ) : (
                <>
                    <p className="text-[13px] font-semibold text-[#52686F]">
                        No exact match for <span className="font-extrabold text-[#08222B]">“{typed}”</span>
                    </p>
                    <p className="mt-0.5 text-[11.5px] font-medium text-[#52686F]">
                        Showing results for similar products.{" "}
                        <button type="button" onClick={askPrices} className="font-extrabold text-[#0F63B5] underline-offset-2 hover:underline">
                            Ask sellers for a price
                        </button>
                    </p>
                </>
            )}
        </div>
    );
}
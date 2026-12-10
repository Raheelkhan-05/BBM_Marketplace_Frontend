// /buy for logged-in buyers, inside the Buy shell (slim header + Buy tabs above), in this order:
//   1. RFQs: summary tiles, Add to my price list, Bulk upload, Explore products
//   2. Sellers: paged logo carousel (View all -> /sellers)
//   3. Pinned products
import { SmoothScrollProvider } from "../providers/SmoothScrollProvider";
import HomeProductFeed from "../components/home/HomeProductFeed.jsx";
import SaveRfqSummary from "../components/save/SaveRfqSummary.jsx";
import HomeTopSellers from "../components/home/HomeTopSellers.jsx";

export default function SavePinnedPage() {
    return (
        <SmoothScrollProvider>
            <div className="lg:px-6">
                <div className="mx-auto min-w-0 max-w-[1240px] px-3 pb-28 pt-2 sm:px-4 md:pb-20 lg:px-0">
                    <SaveRfqSummary />

                    <HomeTopSellers />

                    <section aria-labelledby="buy-pinned" className="mt-4">
                        <div className="mb-2 px-0.5">
                            <h2 id="buy-pinned" className="text-[19px] font-extrabold leading-tight tracking-tight sm:text-[21px]" style={{ color: "#0B1116" }}>
                                Pinned products
                            </h2>
                            <p className="mt-0.5 text-[12.5px] font-medium tracking-wide" style={{ color: "#667077" }}>
                                Products you pinned, ready to reorder
                            </p>
                        </div>
                        {/* No category / search from the Home page leaks in: this view is always the plain pinned list. */}
                        <HomeProductFeed category={null} subcategory={null} q="" forcePinned />
                    </section>
                </div>
            </div>
        </SmoothScrollProvider>
    );
}
// /buy for logged-in buyers: ONLY the pinned products, inside the Buy shell (slim header + Buy tabs above).
import { SmoothScrollProvider } from "../providers/SmoothScrollProvider";
import HomeProductFeed from "../components/home/HomeProductFeed.jsx";

export default function SavePinnedPage() {
    return (
        <SmoothScrollProvider>
            <div className="lg:px-6">
                <div className="mx-auto min-w-0 max-w-[1240px] px-3 pb-28 pt-2 sm:px-4 md:pb-20 lg:px-0">
                    {/* No category / search from the Home page leaks in: this view is always the plain pinned list. */}
                    <HomeProductFeed category={null} subcategory={null} q="" forcePinned />
                </div>
            </div>
        </SmoothScrollProvider>
    );
}
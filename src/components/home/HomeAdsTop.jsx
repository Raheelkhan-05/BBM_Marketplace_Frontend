// components/home/HomeAdsTop.jsx — everything paid/curated that sits ABOVE the product feed on Home:
//   1. the paid hero (home_hero), only when an ad is live. On desktop it sits beside a "Shop by category" panel.
//   2. the shelves: Deal of the Day, then "Shop Top Brands" (HomeTopBrands), then Featured, Limited stock, New arrivals
// home_duo and home_strip are placed between feed sections by HomeProductFeed.
//
// `ads` comes from useLiveAds() in HomeProductFeed. `columns` is the feed's column count and `fillers` are the
// organic tiles (categories) used to fill spare room; both come from HomeProductFeed.
// The brands block follows the active category (`categoryId`), same as the shelves.
import AdBannerBlock from "./AdBannerBlock.jsx";
import HomeShelves from "./HomeShelves.jsx";
import HomeTopBrands from "./HomeTopBrands.jsx";
import useHomeShelves from "../../hooks/useHomeShelves.js";

export default function HomeAdsTop({ ads, categoryId = null, showShelves = true, isPinned, onTogglePin, columns = 1, fillers = null, onFiller }) {
    const { shelves, loading } = useHomeShelves({ categoryId, enabled: showShelves });
    return (
        <>
            <AdBannerBlock placement="home_hero" ads={ads?.home_hero} priority columns={columns} fillers={fillers} onFiller={onFiller} />
            {showShelves && (
                <HomeShelves
                    shelves={shelves}
                    loading={loading}
                    isPinned={isPinned}
                    onTogglePin={onTogglePin}
                    afterDeal={<HomeTopBrands categoryId={categoryId} />}
                />
            )}
        </>
    );
}
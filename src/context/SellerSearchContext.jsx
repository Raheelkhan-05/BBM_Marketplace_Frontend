// src/context/SellerSearchContext.jsx
//
// Carries the seller-search text between the global Header (where the search box is shown on the
// /brand-item/:id/sellers route) and BrandItemSellersPage (which filters its seller list with it).
// Provided once in Layout, around both Header and the page <Outlet />.
import { createContext, useContext, useMemo, useState } from "react";

const SellerSearchContext = createContext(null);
const NOOP = { query: "", setQuery: () => { } };

export function SellerSearchProvider({ children }) {
    const [query, setQuery] = useState("");
    const value = useMemo(() => ({ query, setQuery }), [query]);
    return <SellerSearchContext.Provider value={value}>{children}</SellerSearchContext.Provider>;
}

// Safe to call anywhere: without a provider it behaves as an empty, inert search.
export function useSellerSearch() {
    return useContext(SellerSearchContext) || NOOP;
}
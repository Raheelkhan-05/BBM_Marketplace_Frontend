// src/access/access.js: the ONE list of permissions. Tabs and page blocking both read it.
import { createElement, useCallback, useEffect, useRef } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

const p = (key, label, to, re) => ({ key, label, to, re, area: key.split(".")[0] });
export const PERMISSIONS = [
    p("sell.tasks", "Tasks", "/sell/dashboard", /^\/sell\/dashboard/),
    p("sell.products", "Products", "/sell/products", /^\/sell\/(products|bulk|sell)(\/|$)/),
    p("sell.enquiries", "Enquiries & Questions", "/sell/enquiries", /^\/sell\/(enquiries|enquiry|questions)(\/|$)/),
    p("sell.orders", "Orders & Order Book", "/sell/orders", /^\/sell\/(orders|order-book)(\/|$)/),
    p("sell.transport", "Transport", "/sell/transport", /^\/sell\/transport/),
    p("sell.shop", "Shop", "/sell/shop", /^\/sell\/shop/),
    p("sell.customers", "Customers", "/sell/customers", /^\/sell\/customers/),
    p("sell.ads", "Promote", "/sell/ads", /^\/sell\/ads/),
    p("sell.wallet", "Wallet", "/sell/wallet", /^\/sell\/wallet/),
    p("sell.chat", "Chat", "/sell/chat", /^\/sell\/chat/),
    p("buy.home", "Buy home & RFQ", "/buy", /^\/buy(\/(rfq|dashboard|chat)(\/.*)?)?\/?$/),
    p("buy.orders", "Orders", "/buy/orders", /^\/buy\/orders/),
    p("buy.cart", "Cart", "/buy/cart", /^\/(buy\/)?cart/),
    p("buy.transport", "Transport", "/buy/transport", /^\/buy\/transport/),
    p("buy.credit", "Credit", "/buy/credit", /^\/buy\/credit/),
];

export function useAccess() {
    const { token, profile } = useAuth();
    // Only the server's answer counts; nothing is read from browser storage.
    // null = full access, array = restricted, undefined = not known yet
    const list = !token ? null : profile ? profile.team?.permissions ?? null : undefined;
    const ready = list !== undefined;
    // Until access is known, nothing that needs a permission is shown.
    const canPath = useCallback((path) => {
        const hit = PERMISSIONS.find((x) => x.re.test(path));
        return !hit || (ready && (!list || list.includes(hit.key)));
    }, [list, ready]);
    // where the Buy / Sell button should go; null = hide the button
    const areaHome = useCallback((area) => {
        if (!ready) return null;
        return !list ? `/${area}` : PERMISSIONS.find((x) => x.area === area && list.includes(x.key))?.to ?? null;
    }, [list, ready]);
    return { ready, canPath, areaHome };
}

// Wraps the routes: a blocked page is never mounted, so it can't flash or load its data.
export function AccessGate({ children }) {
    const { initializing, refreshProfile } = useAuth();
    const { pathname } = useLocation();
    const { ready, canPath, areaHome } = useAccess();
    // pick up role changes when the person comes back to the tab
    const reload = useRef(refreshProfile); reload.current = refreshProfile;
    useEffect(() => {
        const on = () => reload.current();
        window.addEventListener("focus", on);
        return () => window.removeEventListener("focus", on);
    }, []);
    const root = pathname.match(/^\/(sell|buy)\/?$/)?.[1];

    if (!ready) {
        if (!root && canPath(pathname)) return children; // public pages don't wait
        if (initializing) return null;
        return createElement("div", { style: { padding: 48, textAlign: "center" } },
            createElement("button", { type: "button", onClick: refreshProfile }, "Couldn't load. Tap to try again"));
    }
    const rootHome = root ? areaHome(root) : null;
    if (root && rootHome !== `/${root}`) return createElement(Navigate, { to: rootHome || "/home", replace: true });
    if (canPath(pathname)) return children;
    const area = pathname.startsWith("/sell") ? "sell" : "buy";
    return createElement(Navigate, { to: areaHome(area) || "/home", replace: true });
}
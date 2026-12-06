import React, { createContext, useContext, useState, useEffect } from 'react';
import type { AepsProvider } from '../lib/services';

type UserRole = 'admin' | 'distributor' | 'retailer';

interface User {
    id: string;
    _id?: string;
    role: UserRole;
    code?: string;
    retailerId?: string;
    distributorId?: string;
    adminId?: string;
    name: string;
    email: string;
    contactNumber?: string;
    profilePicture?: string;
    aadhaarNumber?: string;
    dob?: string;
    /** Services this retailer's distributor has switched off. */
    disabledServices?: string[];
    /** Self signups wait for an admin; absent means approved. */
    verificationStatus?: 'pending' | 'approved' | 'rejected';
    /** Why the admin rejected the signup. */
    verificationNote?: string;
    signupSource?: 'distributor' | 'self';
    /** Set once a self signup's ₹99 onboarding charge is paid. */
    signupFeePaidAt?: string | null;
    isMerchantKycComplete?: boolean;
    /** PaySprint bank pipes the merchant is approved on. */
    activeAepsPipes?: string[];
    /** The AEPS provider(s) the admin put this retailer on; absent means Icchhamati. */
    aepsProvider?: AepsProvider;
}

interface AuthContextType {
    user: User | null;
    token: string | null;
    isInitializing: boolean;
    login: (token: string, user: User, refreshToken?: string) => void;
    logout: (everywhere?: boolean) => void;
    checkSession: () => Promise<void>;
    /** Admin's name while the admin is signed in as someone else. */
    impersonatedBy: string | null;
    startImpersonation: (token: string, user: User) => void;
    stopImpersonation: () => void;
}

/** The admin's own session, parked while they are signed in as a retailer or distributor. */
const ADMIN_SESSION = 'adminSession';
const parkedAdmin = () => {
    try { return JSON.parse(localStorage.getItem(ADMIN_SESSION) || 'null'); } catch { return null; }
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Milliseconds until the stored access token expires; 0 when absent or unreadable. */
const accessTokenMsLeft = () => {
    try {
        const token = localStorage.getItem('token');
        if (!token) return 0;
        const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        return typeof payload.exp === 'number' ? payload.exp * 1000 - Date.now() : 0;
    } catch {
        return 0;
    }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<User | null>(() => {
        const storedUser = localStorage.getItem('user');
        return storedUser ? JSON.parse(storedUser) : null;
    });
    const [token, setToken] = useState<string | null>(() => localStorage.getItem('token'));
    const [isInitializing, setIsInitializing] = useState(false);
    const [impersonatedBy, setImpersonatedBy] = useState<string | null>(() => parkedAdmin()?.user?.name ?? null);

    const save = (newToken: string, newUser: User, refreshToken?: string | null) => {
        setToken(newToken);
        setUser(newUser);
        localStorage.setItem('token', newToken);
        if (refreshToken) localStorage.setItem('refreshToken', refreshToken);
        else localStorage.removeItem('refreshToken');
        localStorage.setItem('user', JSON.stringify(newUser));
    };

    const stopImpersonation = () => {
        const admin = parkedAdmin();
        localStorage.removeItem(ADMIN_SESSION);
        setImpersonatedBy(null);
        if (admin) save(admin.token, admin.user, admin.refreshToken);
        window.location.assign('/admin');
    };

    const startImpersonation = (newToken: string, newUser: User) => {
        localStorage.setItem(ADMIN_SESSION, JSON.stringify({ token, user, refreshToken: localStorage.getItem('refreshToken') }));
        setImpersonatedBy(user?.name ?? 'Admin');
        // No refresh token: the session ends with the 1-hour access token.
        save(newToken, newUser, null);
        window.location.assign('/dashboard');
    };

    const refreshAuthToken = async () => {
        // No stored session means nothing to refresh; skip the guaranteed 401 for visitors.
        if (!localStorage.getItem('token')) return;
        try {
            // The site (shahparpay.in) and the API (api.shahparpay.com) are different
            // sites, so the refresh cookie is third-party and Safari, Brave and
            // incognito Chrome never send it. The body copy is what survives that.
            const res = await fetch(`${import.meta.env.VITE_BACKEND_URL}/api/auth/refresh-token`, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ refreshToken: localStorage.getItem('refreshToken') || undefined }),
            });
            // Only a refused session ends it; a 5xx or a deploy restart is not a logout.
            if (res.status !== 401 && res.status !== 403 && !res.ok) return;
            const data = await res.json();
            if (data.success) {
                const refreshedUser = { ...data.user, role: data.role };
                setToken(data.token);
                setUser(refreshedUser);
                localStorage.setItem('token', data.token);
                if (data.refreshToken) localStorage.setItem('refreshToken', data.refreshToken);
                localStorage.setItem('user', JSON.stringify(refreshedUser));
            } else {
                // If refresh fails, log out completely
                setToken(null);
                setUser(null);
                localStorage.removeItem('token');
                localStorage.removeItem('refreshToken');
                localStorage.removeItem('user');
            }
        } catch (error) {
            console.error("Session restoration failed:", error);
            // Do not log the user out on network errors
        } finally {
            setIsInitializing(false);
        }
    };

    useEffect(() => {
        // Refresh only when the access token is about to expire (it carries its
        // own `exp`), not on every page load. The 1-minute check is local; a
        // hidden tab makes no calls and catches up when it becomes visible.
        const maybeRefresh = () => {
            if (document.visibilityState !== 'visible') return;
            // Signed in as someone else: never refresh (the refresh cookie is the
            // admin's); hand the admin their own session back when it runs out.
            if (parkedAdmin()) {
                if (accessTokenMsLeft() <= 0) stopImpersonation();
                return;
            }
            if (accessTokenMsLeft() > 5 * 60000) return;
            refreshAuthToken();
        };
        maybeRefresh();
        const intervalId = setInterval(maybeRefresh, 60000);
        document.addEventListener('visibilitychange', maybeRefresh);

        return () => {
            clearInterval(intervalId);
            document.removeEventListener('visibilitychange', maybeRefresh);
        };
    }, []);

    const login = (newToken: string, newUser: User, refreshToken?: string) => save(newToken, newUser, refreshToken);

    const logout = async (everywhere = false) => {
        if (parkedAdmin()) return stopImpersonation();
        try {
            await fetch(`${import.meta.env.VITE_BACKEND_URL}/api/auth/logout`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ everywhere }),
                credentials: 'include'
            });
        } catch (e) {
            console.error("Logout API failed", e);
        }
        setToken(null);
        setUser(null);
        localStorage.removeItem('token');
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('user');
    };

    return (
        <AuthContext.Provider value={{ user, token, isInitializing, login, logout, checkSession: refreshAuthToken, impersonatedBy, startImpersonation, stopImpersonation }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) throw new Error("useAuth must be used within an AuthProvider");
    return context;
};

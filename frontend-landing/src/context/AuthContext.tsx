"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import type { User } from "@/types";

export type RoleEnum = User["role"];
export type { User };

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  checkAuth: () => Promise<User | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const SESSION_HINT_KEY = "alaga_has_session";

function hasSessionHint(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

function setSessionHint(active: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (active) {
      window.localStorage.setItem(SESSION_HINT_KEY, "1");
    } else {
      window.localStorage.removeItem(SESSION_HINT_KEY);
    }
  } catch {
    // Ignore storage access errors in private browsing
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();

  const checkAuth = useCallback(async (): Promise<User | null> => {
    setIsLoading(true);
    try {
      const data = await api.get<User>("/auth/me");
      setSessionHint(true);
      setUser(data);
      return data;
    } catch (err) {
      setSessionHint(false);
      setUser(null);
      if (!(err instanceof ApiError && err.status === 401)) {
        console.error("Auth check failed:", err);
      }
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const shouldTryRefresh = hasSessionHint();
    api
      .get<User>("/auth/me", { skipAuthRefresh: !shouldTryRefresh })
      .then((data) => {
        if (!active) return;
        setSessionHint(true);
        setUser(data);
      })
      .catch((err) => {
        if (!active) return;
        setSessionHint(false);
        setUser(null);
        if (!(err instanceof ApiError && err.status === 401)) {
          console.error("Auth check failed:", err);
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout", {});
      setSessionHint(false);
      setUser(null);
      router.push("/login");
    } catch (err) {
      console.error("Logout failed:", err);
    }
  }, [router]);

  return (
    <AuthContext.Provider value={{ user, isLoading, checkAuth, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

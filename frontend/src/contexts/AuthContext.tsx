"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  clearAuthTokens,
  getAccessToken,
  getMe,
  getRefreshToken,
  loginUser,
  registerUser,
} from "@/lib/api";
import type { UserPublic } from "@/types/ielts";

interface LoginInput {
  identifier: string;
  password: string;
}

interface RegisterInput {
  email: string;
  username: string;
  full_name?: string;
  password: string;
}

interface AuthContextValue {
  user: UserPublic | null;
  loading: boolean;
  isAdmin: boolean;
  login: (input: LoginInput) => Promise<UserPublic>;
  register: (input: RegisterInput) => Promise<UserPublic>;
  logout: () => void;
  refreshUser: () => Promise<UserPublic | null>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async (): Promise<UserPublic | null> => {
    const hasToken = Boolean(getAccessToken() || getRefreshToken());
    if (!hasToken) {
      setUser(null);
      return null;
    }
    try {
      const me = await getMe();
      setUser(me);
      return me;
    } catch {
      clearAuthTokens();
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoading(true);
      await refreshUser();
      if (active) setLoading(false);
    };
    void init();
    return () => {
      active = false;
    };
  }, [refreshUser]);

  const login = useCallback(async (input: LoginInput): Promise<UserPublic> => {
    const res = await loginUser(input);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(
    async (input: RegisterInput): Promise<UserPublic> => {
      const res = await registerUser(input);
      setUser(res.user);
      return res.user;
    },
    []
  );

  const logout = useCallback(() => {
    clearAuthTokens();
    setUser(null);
  }, []);

  const isAdmin = Boolean(user && (user.is_staff || user.is_superuser));

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAdmin,
      login,
      register,
      logout,
      refreshUser,
    }),
    [user, loading, isAdmin, login, register, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}

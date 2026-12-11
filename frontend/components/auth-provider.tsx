"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiClientError } from "@/lib/api-client.mjs";
import { authApi } from "@/lib/auth-api.mjs";

export type AuthUser = Readonly<{
  id: string;
  email: string;
}>;

type AuthStatus = "checking" | "authenticated" | "anonymous" | "unavailable";

type AuthContextValue = Readonly<{
  status: AuthStatus;
  user: AuthUser | null;
  isSigningIn: boolean;
  isSigningOut: boolean;
  sessionError: string | null;
  logoutError: string | null;
  restoreSession: () => Promise<void>;
  signIn: (credentials: {
    email: string;
    password: string;
  }) => Promise<AuthUser>;
  signOut: () => Promise<boolean>;
}>;

const AuthContext = createContext<AuthContextValue | null>(null);

function isUnauthenticated(error: unknown): boolean {
  return error instanceof ApiClientError && error.status === 401;
}

function isSessionUnavailable(error: unknown): boolean {
  return (
    !(error instanceof ApiClientError) ||
    error.status === 0 ||
    error.status >= 500
  );
}

export function AuthProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [status, setStatus] = useState<AuthStatus>("checking");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const operationId = useRef(0);

  const restoreSession = useCallback(async () => {
    const currentOperation = ++operationId.current;
    setStatus("checking");
    setSessionError(null);

    try {
      let currentUser;
      try {
        currentUser = await authApi.getCurrentUser();
      } catch (error) {
        if (
          process.env.NEXT_PUBLIC_DEMO_MODE !== "true" ||
          !isUnauthenticated(error)
        ) {
          throw error;
        }
        await authApi.startDemoSession();
        currentUser = await authApi.getCurrentUser();
      }
      if (operationId.current !== currentOperation) {
        return;
      }

      setUser(currentUser);
      setStatus("authenticated");
    } catch (error) {
      if (operationId.current !== currentOperation) {
        return;
      }

      if (isUnauthenticated(error)) {
        setUser(null);
        setStatus("anonymous");
        return;
      }

      setStatus("unavailable");
      setSessionError(
        "We could not check your session. Retry before using account features.",
      );
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void restoreSession();
      }
    });
    return () => {
      active = false;
      operationId.current += 1;
    };
  }, [restoreSession]);

  const signIn = useCallback(
    async (credentials: { email: string; password: string }) => {
      const currentOperation = ++operationId.current;
      setStatus("checking");
      setSessionError(null);
      setLogoutError(null);
      setIsSigningIn(true);

      try {
        const authenticatedUser = await authApi.login(credentials);
        if (operationId.current === currentOperation) {
          setUser(authenticatedUser);
          setStatus("authenticated");
        }
        return authenticatedUser;
      } catch (error) {
        if (operationId.current === currentOperation) {
          setUser(null);
          if (isSessionUnavailable(error)) {
            setStatus("unavailable");
            setSessionError(
              "We could not confirm your session. Retry the session check before continuing.",
            );
          } else {
            setStatus("anonymous");
          }
        }
        throw error;
      } finally {
        if (operationId.current === currentOperation) {
          setIsSigningIn(false);
        }
      }
    },
    [],
  );

  const signOut = useCallback(async () => {
    const currentOperation = ++operationId.current;
    setIsSigningOut(true);
    setLogoutError(null);

    try {
      await authApi.logout();
      if (operationId.current === currentOperation) {
        setUser(null);
        setStatus("anonymous");
      }
      return true;
    } catch {
      if (operationId.current === currentOperation) {
        setLogoutError(
          "We could not sign you out. Check your connection and try again.",
        );
      }
      return false;
    } finally {
      if (operationId.current === currentOperation) {
        setIsSigningOut(false);
      }
    }
  }, []);

  const value = useMemo(
    () => ({
      status,
      user,
      isSigningIn,
      isSigningOut,
      sessionError,
      logoutError,
      restoreSession,
      signIn,
      signOut,
    }),
    [
      isSigningIn,
      isSigningOut,
      logoutError,
      restoreSession,
      sessionError,
      signIn,
      signOut,
      status,
      user,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }

  return context;
}


"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const INACTIVITY_LIMIT = 15 * 60 * 1000; // 15 minutes

export default function SessionTimeout() {
  const pathname = usePathname();

  useEffect(() => {
    // Do not run the inactivity timer on the login page
    if (pathname === "/login") return;

    const supabase = createClient();

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    let isLoggingOut = false;

    const clearTimer = () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = undefined;
      }
    };

    const logout = async () => {
      if (!active || isLoggingOut) return;

      isLoggingOut = true;
      clearTimer();

      try {
        // Confirm that the user is still authenticated
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session) return;

        // Sign out the user
        await supabase.auth.signOut();
      } catch (error) {
        console.error("Automatic logout error:", error);
      } finally {
        if (active) {
          window.location.replace("/login?reason=timeout");
        }
      }
    };

    const resetTimer = () => {
      if (!active || isLoggingOut) return;

      clearTimer();

      timeoutId = setTimeout(() => {
        void logout();
      }, INACTIVITY_LIMIT);
    };

    const checkSession = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!active) return;

        // Only start the timer if a user is logged in
        if (session) {
          resetTimer();
        }
      } catch (error) {
        console.error("Session check error:", error);
      }
    };

    const events: (keyof WindowEventMap)[] = [
      "mousemove",
      "mousedown",
      "keydown",
      "scroll",
      "touchstart",
      "click",
    ];

    const handleActivity = () => {
      resetTimer();
    };

    events.forEach((eventName) => {
      window.addEventListener(eventName, handleActivity, {
        passive: true,
      });
    });

    // Start the timer after checking authentication
    void checkSession();

    // Listen for authentication changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        resetTimer();
      } else {
        clearTimer();
      }
    });

    return () => {
      active = false;
      clearTimer();

      events.forEach((eventName) => {
        window.removeEventListener(eventName, handleActivity);
      });

      subscription.unsubscribe();
    };
  }, [pathname]);

  return null;
}

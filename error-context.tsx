"use client";
import { createContext, useContext, type ReactNode } from "react";

const Ctx = createContext<Record<string, string>>({});
/** Server layout passes the translated error-code dictionary once; every form reads it through useErrorDict(). */
export const ErrorProvider = ({ dict, children }: { dict: Record<string, string>; children: ReactNode }) => <Ctx.Provider value={dict}>{children}</Ctx.Provider>;
export const useErrorDict = () => useContext(Ctx);

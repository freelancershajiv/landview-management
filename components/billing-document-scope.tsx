"use client";
import { createContext } from "react";
export const BillingDocumentScope=createContext<{projectId:string;onBusyChange:(busy:boolean)=>void}|null>(null);

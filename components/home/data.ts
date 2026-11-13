import { cache } from "react";
import { prisma } from "@/lib/db";
import { loadHomeLedgers } from "@/lib/home-ledgers";

/** One ledger load per request, shared by the stack, the right rail and the cold-start check. */
export const homeRows = cache((userId: string) => loadHomeLedgers(prisma, userId));

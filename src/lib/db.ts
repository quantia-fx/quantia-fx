import { PrismaClient } from "@prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

let prismaInstance: PrismaClient;

if (typeof window === "undefined") {
  if (globalForPrisma.prisma) {
    prismaInstance = globalForPrisma.prisma;
  } else {
    const adapter = new PrismaBetterSqlite3({
      url: process.env.DATABASE_URL || "file:dev.db",
    });

    prismaInstance = new PrismaClient({ adapter });
    if (process.env.NODE_ENV !== "production") {
      globalForPrisma.prisma = prismaInstance;
    }
  }
} else {
  prismaInstance = null as unknown as PrismaClient;
}

export const db = prismaInstance;

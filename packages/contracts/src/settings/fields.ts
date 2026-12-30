import { z } from "zod";

export const amount = z.number().nonnegative();
export const days = z.number().int().positive();
export const hours = z.number().positive();

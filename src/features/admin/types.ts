import type { AspectRatio } from "@/config/product";

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  locale: string;
  emailVerified: boolean;
  disabledAt: string | null;
  balance: number;
  createdAt: string;
  updatedAt: string;
};

export type AdminUsersResponse = {
  users: AdminUser[];
  page: number;
  pageSize: number;
  hasMore: boolean;
};

export type AdminTemplate = {
  id: string;
  slug: string;
  titleZh: string;
  titleEn: string;
  descriptionZh: string;
  descriptionEn: string;
  promptPrefix: string;
  defaultRatio: AspectRatio;
  coverUrl: string;
  enabled: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type AdminTemplatesResponse = {
  templates: AdminTemplate[];
  page: number;
  pageSize: number;
  hasMore: boolean;
};

export type AdminTaskStatus = "queued" | "processing" | "completed" | "partially_failed" | "failed";

export type AdminItemStatus =
  "queued" | "submitting" | "processing" | "finalizing" | "succeeded" | "failed";

export type AdminTask = {
  batchId: string;
  userId: string;
  status: AdminTaskStatus;
  promptLength: number;
  requestedCount: number;
  cost: number;
  itemStatusCounts: Record<AdminItemStatus, number>;
  retryCount: number;
  refundedCount: number;
  unrefundedFailedCount: number;
  errorCodes: string[];
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
};

export type AdminTasksResponse = {
  tasks: AdminTask[];
  page: number;
  pageSize: number;
  hasMore: boolean;
};

export type AdminNotice = { kind: "success"; message: string } | { kind: "error"; message: string };

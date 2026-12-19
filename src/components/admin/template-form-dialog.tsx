"use client";

import { AlertCircle, ImageIcon, LoaderCircle, Save, Upload } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ALLOWED_ASPECT_RATIOS, type AspectRatio, type SupportedLocale } from "@/config/product";
import {
  MAX_ADMIN_COVER_BYTES,
  adminErrorMessage,
  responseErrorCode,
} from "@/features/admin/client";
import type { AdminNotice, AdminTemplate } from "@/features/admin/types";
import { getAppMessages } from "@/features/i18n/messages";
import { AdminDialog } from "./admin-dialog";

type TemplateFormDialogProps = {
  locale: SupportedLocale;
  mode: "create" | "edit";
  template?: AdminTemplate;
  onClose: () => void;
  onSaved: (notice: AdminNotice) => void;
};

export function TemplateFormDialog({
  locale,
  mode,
  template,
  onClose,
  onSaved,
}: TemplateFormDialogProps) {
  const copy = getAppMessages(locale);
  const [slug, setSlug] = useState(template?.slug ?? "");
  const [titleZh, setTitleZh] = useState(template?.titleZh ?? "");
  const [titleEn, setTitleEn] = useState(template?.titleEn ?? "");
  const [descriptionZh, setDescriptionZh] = useState(template?.descriptionZh ?? "");
  const [descriptionEn, setDescriptionEn] = useState(template?.descriptionEn ?? "");
  const [promptPrefix, setPromptPrefix] = useState(template?.promptPrefix ?? "");
  const [defaultRatio, setDefaultRatio] = useState<AspectRatio>(template?.defaultRatio ?? "1:1");
  const [sortOrder, setSortOrder] = useState(String(template?.sortOrder ?? 0));
  const [enabled, setEnabled] = useState(template?.enabled ?? true);
  const [reason, setReason] = useState("");
  const [cover, setCover] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  function chooseCover(file: File | null) {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setFormError(null);
    if (!file) {
      setCover(null);
      return;
    }
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setCover(null);
      setFormError(copy.AdminPage.templates.imageTypeError);
      return;
    }
    if (file.size > MAX_ADMIN_COVER_BYTES) {
      setCover(null);
      setFormError(copy.AdminPage.templates.imageSizeError);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    previewUrlRef.current = objectUrl;
    setPreviewUrl(objectUrl);
    setCover(file);
  }

  async function submitTemplate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
      [titleZh, titleEn, descriptionZh, descriptionEn, promptPrefix].some(
        (value) => value.trim().length === 0,
      )
    ) {
      setFormError(copy.AdminPage.errors.invalid_input);
      return;
    }
    const parsedSortOrder = Number(sortOrder);
    if (!Number.isInteger(parsedSortOrder) || parsedSortOrder < 0 || parsedSortOrder > 10_000) {
      setFormError(copy.AdminPage.errors.invalid_input);
      return;
    }
    if (reason.trim().length === 0) {
      setFormError(copy.AdminPage.templates.reasonError);
      return;
    }
    if (mode === "create" && !cover) {
      setFormError(copy.AdminPage.templates.imageRequired);
      return;
    }

    const form = new FormData();
    form.set("slug", slug);
    form.set("titleZh", titleZh);
    form.set("titleEn", titleEn);
    form.set("descriptionZh", descriptionZh);
    form.set("descriptionEn", descriptionEn);
    form.set("promptPrefix", promptPrefix);
    form.set("defaultRatio", defaultRatio);
    form.set("sortOrder", String(parsedSortOrder));
    form.set("enabled", String(enabled));
    form.set("reason", reason);
    if (cover) form.set("cover", cover);

    setIsSubmitting(true);
    setFormError(null);
    try {
      const response = await fetch(
        mode === "create" ? "/api/admin/templates" : `/api/admin/templates/${template!.id}`,
        {
          method: mode === "create" ? "POST" : "PATCH",
          headers: { accept: "application/json" },
          body: form,
        },
      );
      if (!response.ok) {
        const code = await responseErrorCode(response);
        setFormError(adminErrorMessage(code, copy.AdminPage.errors));
        return;
      }
      onSaved({
        kind: "success",
        message:
          mode === "create"
            ? copy.AdminPage.templates.successCreate
            : copy.AdminPage.templates.successEdit,
      });
    } catch {
      setFormError(copy.AdminPage.errors.network);
    } finally {
      setIsSubmitting(false);
    }
  }

  const title =
    mode === "create"
      ? copy.AdminPage.templates.formTitleCreate
      : copy.AdminPage.templates.formTitleEdit;
  const imageSource = previewUrl ?? template?.coverUrl ?? null;

  return (
    <AdminDialog
      titleId="template-form-title"
      descriptionId="template-form-description"
      onClose={onClose}
      closeLabel={copy.AdminPage.actions.close}
      pending={isSubmitting}
      maxWidthClassName="max-w-3xl"
    >
      <form noValidate onSubmit={(event) => void submitTemplate(event)}>
        <h2 id="template-form-title" className="text-lg font-semibold">
          {title}
        </h2>
        <p id="template-form-description" className="text-muted mt-1 text-sm leading-6">
          {mode === "create"
            ? copy.AdminPage.templates.formDescriptionCreate
            : copy.AdminPage.templates.formDescriptionEdit}
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="template-slug" className="text-sm font-medium">
              {copy.AdminPage.templates.fields.slug}
            </label>
            <input
              id="template-slug"
              data-autofocus
              required
              maxLength={80}
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
              disabled={isSubmitting}
              className="border-border bg-surface focus:border-accent mt-2 min-h-11 w-full rounded-md border px-3 text-sm outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <label htmlFor="template-title-zh" className="text-sm font-medium">
              {copy.AdminPage.templates.fields.titleZh}
            </label>
            <input
              id="template-title-zh"
              required
              maxLength={120}
              value={titleZh}
              onChange={(event) => setTitleZh(event.target.value)}
              disabled={isSubmitting}
              className="border-border bg-surface focus:border-accent mt-2 min-h-11 w-full rounded-md border px-3 text-sm outline-none disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="template-title-en" className="text-sm font-medium">
              {copy.AdminPage.templates.fields.titleEn}
            </label>
            <input
              id="template-title-en"
              required
              maxLength={120}
              value={titleEn}
              onChange={(event) => setTitleEn(event.target.value)}
              disabled={isSubmitting}
              className="border-border bg-surface focus:border-accent mt-2 min-h-11 w-full rounded-md border px-3 text-sm outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <label htmlFor="template-description-zh" className="text-sm font-medium">
              {copy.AdminPage.templates.fields.descriptionZh}
            </label>
            <textarea
              id="template-description-zh"
              required
              maxLength={500}
              rows={3}
              value={descriptionZh}
              onChange={(event) => setDescriptionZh(event.target.value)}
              disabled={isSubmitting}
              className="border-border bg-surface focus:border-accent mt-2 min-h-24 w-full resize-y rounded-md border px-3 py-2 text-sm outline-none disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="template-description-en" className="text-sm font-medium">
              {copy.AdminPage.templates.fields.descriptionEn}
            </label>
            <textarea
              id="template-description-en"
              required
              maxLength={500}
              rows={3}
              value={descriptionEn}
              onChange={(event) => setDescriptionEn(event.target.value)}
              disabled={isSubmitting}
              className="border-border bg-surface focus:border-accent mt-2 min-h-24 w-full resize-y rounded-md border px-3 py-2 text-sm outline-none disabled:opacity-60"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="template-prompt-prefix" className="text-sm font-medium">
              {copy.AdminPage.templates.fields.promptPrefix}
            </label>
            <textarea
              id="template-prompt-prefix"
              required
              maxLength={1000}
              rows={3}
              value={promptPrefix}
              onChange={(event) => setPromptPrefix(event.target.value)}
              disabled={isSubmitting}
              className="border-border bg-surface focus:border-accent mt-2 min-h-24 w-full resize-y rounded-md border px-3 py-2 text-sm outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <label htmlFor="template-default-ratio" className="text-sm font-medium">
              {copy.AdminPage.templates.fields.defaultRatio}
            </label>
            <select
              id="template-default-ratio"
              value={defaultRatio}
              onChange={(event) => setDefaultRatio(event.target.value as AspectRatio)}
              disabled={isSubmitting}
              className="border-border bg-surface focus:border-accent mt-2 min-h-11 w-full rounded-md border px-3 text-sm outline-none disabled:opacity-60"
            >
              {ALLOWED_ASPECT_RATIOS.map((ratio) => (
                <option key={ratio} value={ratio}>
                  {ratio}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="template-sort-order" className="text-sm font-medium">
              {copy.AdminPage.templates.fields.sortOrder}
            </label>
            <input
              id="template-sort-order"
              type="number"
              inputMode="numeric"
              min="0"
              max="10000"
              step="1"
              required
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value)}
              disabled={isSubmitting}
              className="border-border bg-surface focus:border-accent mt-2 min-h-11 w-full rounded-md border px-3 text-sm outline-none disabled:opacity-60"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="template-enabled"
              className="inline-flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium"
            >
              <input
                id="template-enabled"
                type="checkbox"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
                disabled={isSubmitting}
                className="accent-accent size-5"
              />
              <span>{copy.AdminPage.templates.fields.enabled}</span>
            </label>
            <p className="text-muted text-xs leading-5">
              {copy.AdminPage.templates.fields.enabledHint}
            </p>
          </div>

          <div className="sm:col-span-2">
            <p className="text-muted mt-1 text-xs leading-5">
              {copy.AdminPage.templates.fields.coverHint}
            </p>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
              <div>
                <label
                  htmlFor="template-cover"
                  className="border-border bg-surface hover:bg-canvas focus-within:ring-accent focus-within:ring-offset-canvas inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors focus-within:ring-2 focus-within:ring-offset-2"
                >
                  <input
                    id="template-cover"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) => chooseCover(event.target.files?.[0] ?? null)}
                    disabled={isSubmitting}
                    className="sr-only"
                  />
                  <Upload aria-hidden="true" size={16} />
                  <span>{copy.AdminPage.templates.fields.cover}</span>
                </label>
                {mode === "edit" && template ? (
                  <p className="text-muted mt-2 text-xs">{copy.AdminPage.templates.currentCover}</p>
                ) : null}
              </div>
              <div className="border-border bg-canvas relative aspect-[4/3] overflow-hidden rounded-md border">
                {imageSource ? (
                  <Image
                    src={imageSource}
                    alt={copy.AdminPage.templates.previewAlt}
                    fill
                    unoptimized
                    sizes="224px"
                    className="object-cover"
                  />
                ) : (
                  <div className="text-muted flex h-full items-center justify-center">
                    <ImageIcon aria-hidden="true" size={24} />
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="template-reason" className="text-sm font-medium">
              {copy.AdminPage.templates.fields.reason}
            </label>
            <p id="template-reason-help" className="text-muted mt-1 text-xs">
              {copy.AdminPage.templates.fields.reasonHint}
            </p>
            <textarea
              id="template-reason"
              required
              maxLength={500}
              rows={2}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              aria-describedby="template-reason-help"
              disabled={isSubmitting}
              className="border-border bg-surface focus:border-accent mt-2 min-h-20 w-full resize-y rounded-md border px-3 py-2 text-sm outline-none disabled:opacity-60"
            />
          </div>
        </div>

        {formError ? (
          <p role="alert" className="text-accent mt-4 flex items-start gap-2 text-sm">
            <AlertCircle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
            <span>{formError}</span>
          </p>
        ) : null}

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium disabled:opacity-60"
          >
            {copy.AdminPage.actions.cancel}
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="bg-foreground hover:bg-accent inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold text-white transition-colors disabled:cursor-wait disabled:opacity-60"
          >
            {isSubmitting ? (
              <LoaderCircle aria-hidden="true" size={16} className="motion-safe:animate-spin" />
            ) : (
              <Save aria-hidden="true" size={16} />
            )}
            <span>
              {isSubmitting
                ? copy.AdminPage.templates.saving
                : mode === "create"
                  ? copy.AdminPage.templates.saveCreate
                  : copy.AdminPage.templates.saveEdit}
            </span>
          </button>
        </div>
      </form>
    </AdminDialog>
  );
}

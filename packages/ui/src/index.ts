// Shared, accessible UI building blocks for the paii sites.
//
// Consumers compile this TypeScript source themselves: add "@paii/ui" to
// the app's next.config `transpilePackages`, and this folder's src to its
// tailwind `content` globs so the default classes are generated.
export {
  Dialog,
  DialogTitle,
  DialogDescription,
  getFocusable,
  DEFAULT_OVERLAY_CLASS,
  DEFAULT_PANEL_CLASS,
  type DialogProps,
  type DialogTitleProps,
  type DialogDescriptionProps,
} from "./dialog";
export {
  ConfirmDialog,
  ConfirmDialogProvider,
  useConfirm,
  type ConfirmOptions,
  type ConfirmRequest,
  type ConfirmFn,
  type ConfirmClassNames,
  type ConfirmLabels,
  type ConfirmDialogProps,
  type ConfirmDialogProviderProps,
} from "./confirm";
export { Field, type FieldProps, type FieldControlProps } from "./field";

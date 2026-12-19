import { SetMetadata } from "@nestjs/common";

export const ADMIN_PERMISSION_KEY = "adminPermission";
export const RequireAdminPermission = (...perms: string[]) => SetMetadata(ADMIN_PERMISSION_KEY, perms);

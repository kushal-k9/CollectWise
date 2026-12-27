import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { DataTable, type Column } from "@/components/common/DataTable";
import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { useCurrentUser } from "@/hooks/useAuth";
import { PASSWORD_MIN_LENGTH } from "@/pages/auth/schemas";
import { errorMessage } from "@/services/http";
import { queryKeys } from "@/services/queryKeys";
import { usersService } from "@/services/users";
import type { User, UserRole, UserUpdate } from "@/types/api";
import { formatDateTime } from "@/utils/dates";
import { applyFieldErrors } from "@/utils/forms";
import { ROLE_LABELS } from "@/utils/labels";

import { inviteSchema, type InviteValues } from "./settingsSchemas";

const ROLE_OPTIONS = (Object.entries(ROLE_LABELS) as [UserRole, string][]).map(
  ([value, label]): SelectOption<UserRole> => ({ value, label }),
);

export function TeamTab() {
  const queryClient = useQueryClient();
  const { user: currentUser } = useCurrentUser();
  const [inviting, setInviting] = useState(false);
  const [deactivating, setDeactivating] = useState<User | null>(null);

  const users = useQuery({ queryKey: queryKeys.users, queryFn: usersService.list });

  const update = useMutation({
    mutationFn: ({ user, body }: { user: User; body: UserUpdate }) => usersService.update(user.id, body),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.users });
      toast.success(`${updated.full_name} updated`);
      setDeactivating(null);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const columns: Column<User>[] = [
    {
      id: "name",
      header: "Name",
      cell: (member) => (
        <>
          <p className="font-medium text-zinc-900">
            {member.full_name}
            {member.id === currentUser.id ? <span className="ml-1.5 font-normal text-zinc-500">(you)</span> : null}
          </p>
          <p className="text-xs text-zinc-500">{member.email}</p>
        </>
      ),
    },
    {
      id: "role",
      header: "Role",
      className: "w-48",
      cell: (member) =>
        member.id === currentUser.id || !member.is_active ? (
          ROLE_LABELS[member.role]
        ) : (
          <Select
            aria-label={`Role for ${member.full_name}`}
            className="h-7"
            value={member.role}
            options={ROLE_OPTIONS}
            disabled={update.isPending}
            onValueChange={(role) => role !== member.role && update.mutate({ user: member, body: { role } })}
          />
        ),
    },
    {
      id: "status",
      header: "Status",
      cell: (member) => (member.is_active ? <Badge>Active</Badge> : <Badge tone="muted">Deactivated</Badge>),
    },
    {
      id: "last_login",
      header: "Last sign-in",
      className: "whitespace-nowrap",
      cell: (member) => (member.last_login_at ? formatDateTime(member.last_login_at) : "Never"),
    },
    {
      id: "actions",
      header: "",
      align: "right",
      cell: (member) =>
        member.id === currentUser.id ? null : member.is_active ? (
          <Button size="sm" variant="ghost" onClick={() => setDeactivating(member)}>
            Deactivate
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={update.isPending}
            onClick={() => update.mutate({ user: member, body: { is_active: true } })}
          >
            Reactivate
          </Button>
        ),
    },
  ];

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-[13px] text-zinc-600">People who can sign in to this organization.</p>
        <Button variant="primary" onClick={() => setInviting(true)}>
          <UserPlus />
          Add user
        </Button>
      </div>
      <DataTable
        label="Team members"
        columns={columns}
        rows={users.data}
        rowKey={(member) => member.id}
        query={users}
        empty={{ title: "No users" }}
      />

      <Dialog open={inviting} onOpenChange={setInviting}>
        <DialogContent size="sm">
          <InviteForm onDone={() => setInviting(false)} />
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(open) => !open && setDeactivating(null)}
        title="Deactivate user"
        description={
          deactivating
            ? `${deactivating.full_name} will be signed out and unable to sign in. Their past activity stays on record.`
            : null
        }
        confirmLabel="Deactivate"
        destructive
        isPending={update.isPending}
        onConfirm={() => deactivating && update.mutate({ user: deactivating, body: { is_active: false } })}
      />
    </>
  );
}

function InviteForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { full_name: "", email: "", role: "finance_agent", password: "" },
  });

  const create = useMutation({
    mutationFn: usersService.create,
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.users });
      toast.success(`${created.full_name} added`);
      onDone();
    },
    onError: (error) => applyFieldErrors(error, setError, ["full_name", "email", "role", "password"]),
  });

  return (
    <form onSubmit={handleSubmit((values) => create.mutate(values))} noValidate>
      <DialogHeader title="Add user" description="Share the temporary password with them directly." />
      <DialogBody className="flex flex-col gap-4">
        <FormError error={create.error} />
        <FormField label="Full name" htmlFor="invite_name" error={errors.full_name?.message}>
          <Input id="invite_name" aria-invalid={!!errors.full_name} {...register("full_name")} />
        </FormField>
        <FormField label="Email" htmlFor="invite_email" error={errors.email?.message}>
          <Input id="invite_email" type="email" aria-invalid={!!errors.email} {...register("email")} />
        </FormField>
        <FormField label="Role" htmlFor="invite_role" error={errors.role?.message}>
          <Controller
            control={control}
            name="role"
            render={({ field }) => (
              <Select id="invite_role" value={field.value} onValueChange={field.onChange} options={ROLE_OPTIONS} />
            )}
          />
        </FormField>
        <FormField
          label="Temporary password"
          htmlFor="invite_password"
          error={errors.password?.message}
          hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
        >
          <Input
            id="invite_password"
            type="password"
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            {...register("password")}
          />
        </FormField>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onDone} disabled={create.isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={create.isPending}>
          {create.isPending ? "Adding…" : "Add user"}
        </Button>
      </DialogFooter>
    </form>
  );
}

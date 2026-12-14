import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { HexAvatar } from "@/shared/components/atoms/HexAvatar";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { Field } from "@/shared/components/molecules/Field";
import { DataTable, type Column } from "@/shared/components/organisms/DataTable";
import { useAuth } from "@/hooks/use-auth";
import { api } from "@/lib/api";

export const Route = createFileRoute("/usuarios")({
  head: () => ({ meta: [{ title: "Usuários · InterlinkedLog" }] }),
  component: UsuariosPage,
});

interface UserItem {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  last_access_at: string | null;
}

interface NewUser {
  name: string;
  email: string;
  password: string;
  role: string;
}

const EMPTY: NewUser = { name: "", email: "", password: "", role: "Usuário" };

function validate(f: NewUser): Partial<Record<keyof NewUser, string>> {
  const e: Partial<Record<keyof NewUser, string>> = {};
  if (!f.name.trim()) e.name = "Informe o nome.";
  if (!/^\S+@\S+\.\S+$/.test(f.email)) e.email = "Informe um e-mail válido.";
  if (f.password.length < 6) e.password = "A senha precisa de pelo menos 6 caracteres.";
  return e;
}

function UsuariosPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<NewUser>(EMPTY);
  const [touched, setTouched] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<{ data: UserItem[] }>("/users").then((r) => r.data),
  });

  const create = useMutation({
    mutationFn: (body: NewUser) =>
      api.post<{ data?: { id?: string }; id?: string }>("/users", body),
    onSuccess: (res) => {
      setOpen(false);
      setCreatedId(res?.data?.id ?? res?.id ?? null);
      void queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.success(`${form.name.split(" ")[0]} agora tem acesso à plataforma.`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const errors = touched ? validate(form) : {};

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (Object.keys(validate(form)).length > 0) return;
    create.mutate(form);
  };

  const openDialog = () => {
    setForm(EMPTY);
    setTouched(false);
    setOpen(true);
  };

  const columns: Column<UserItem>[] = [
    {
      id: "nome",
      header: "Nome",
      cell: (u) => (
        <span className="flex items-center gap-2.5">
          <HexAvatar name={u.name} className="h-7 w-8" />
          <span className="font-medium">{u.name}</span>
          {u.id === user?.id && (
            <span className="rounded-full bg-primary/10 px-1.5 text-2xs font-medium text-primary">
              você
            </span>
          )}
        </span>
      ),
      sortValue: (u) => u.name,
    },
    {
      id: "email",
      header: "E-mail",
      cell: (u) => <span className="text-muted-foreground">{u.email}</span>,
      sortValue: (u) => u.email,
    },
    { id: "papel", header: "Papel", cell: (u) => u.role, sortValue: (u) => u.role },
    {
      id: "status",
      header: "Status",
      cell: (u) => <StatusBadge status={u.status} />,
      sortValue: (u) => u.status,
      mobile: "trailing",
    },
    {
      id: "acesso",
      header: "Último acesso",
      cell: (u) => <span className="num text-muted-foreground">{u.last_access_at ?? "—"}</span>,
      sortValue: (u) => u.last_access_at,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Usuários"
        subtitle="Membros da sua organização e o que cada um pode acessar."
        actions={
          <Button onClick={openDialog}>
            <Plus /> Novo usuário
          </Button>
        }
      />

      <DataTable
        data={data}
        columns={columns}
        rowKey={(u) => u.id}
        loading={isLoading}
        caption="Usuários"
        initialSort={{ id: "nome", dir: "asc" }}
        highlightKey={createdId}
        empty={
          <EmptyState
            icon={Users}
            title="Só você por aqui"
            description="Adicione quem cota, contrata ou acompanha fretes na sua empresa."
            action={
              <Button size="sm" onClick={openDialog}>
                <UserPlus /> Adicionar usuário
              </Button>
            }
          />
        }
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={submit} noValidate className="space-y-5">
            <DialogHeader>
              <DialogTitle>Novo usuário</DialogTitle>
              <DialogDescription>
                A pessoa entra com este e-mail e a senha que você definir.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <Field label="Nome" required error={errors.name}>
                <Input
                  autoFocus
                  autoComplete="off"
                  placeholder="Nome completo"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </Field>
              <Field label="E-mail" required error={errors.email}>
                <Input
                  type="email"
                  autoComplete="off"
                  placeholder="nome@empresa.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </Field>
              <Field
                label="Senha inicial"
                required
                error={errors.password}
                hint="Mínimo de 6 caracteres."
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
              </Field>
              <Field
                label="Papel"
                controlId="novo-usuario-papel"
                hint={
                  form.role === "Admin"
                    ? "Vê faturas, usuários, auditoria e logs."
                    : "Cota, contrata e acompanha fretes."
                }
              >
                <Select value={form.role} onValueChange={(role) => setForm({ ...form, role })}>
                  <SelectTrigger id="novo-usuario-papel">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Usuário">Usuário</SelectItem>
                    <SelectItem value="Admin">Admin</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending && <Loader2 className="animate-spin" />}
                Adicionar usuário
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

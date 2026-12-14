import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Loader2, Lock } from "lucide-react";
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
import { api } from "@/lib/api";
import { Field } from "@/shared/components/molecules/Field";
import type { CarrierItem, GatewayInfo } from "./types";

/**
 * Credenciais da API de uma transportadora. Os campos vêm do gateway (cada API
 * exige segredos diferentes) e o backend valida contra a mesma lista.
 */
export function ConnectDialog({
  carrier,
  gateways,
  onClose,
}: {
  carrier: CarrierItem | null;
  gateways: GatewayInfo[] | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const info = gateways?.find((g) => g.name === carrier?.gateway);
  const required = info?.required_secrets ?? [];

  const save = useMutation({
    mutationFn: (body: { carrier_id: string; gateway: string; secrets: Record<string, string> }) =>
      api.post("/carrier-credentials", body),
    onSuccess: () => {
      toast.success(`${carrier?.name} conectada. As próximas cotações já usam a API.`);
      void queryClient.invalidateQueries({ queryKey: ["carriers"] });
      void queryClient.invalidateQueries({ queryKey: ["carrier-credentials"] });
      setSecrets({});
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const filled = required.every((k) => (secrets[k] ?? "").trim() !== "");

  return (
    <Dialog
      open={!!carrier}
      onOpenChange={(o) => {
        if (!o) {
          setSecrets({});
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (carrier?.gateway && filled)
              save.mutate({ carrier_id: carrier.id, gateway: carrier.gateway, secrets });
          }}
          className="space-y-5"
        >
          <DialogHeader>
            <DialogTitle>Conectar {carrier?.name}</DialogTitle>
            <DialogDescription className="flex items-start gap-1.5">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              As credenciais ficam criptografadas e não aparecem de novo depois de salvas.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {required.map((key, i) => (
              <Field
                key={key}
                label={<span className="capitalize">{key.replace(/_/g, " ")}</span>}
                hint={info?.secret_hints?.[key]}
                required
              >
                <Input
                  autoFocus={i === 0}
                  type={key.includes("password") || key.includes("secret") ? "password" : "text"}
                  value={secrets[key] ?? ""}
                  autoComplete="off"
                  onChange={(e) => setSecrets({ ...secrets, [key]: e.target.value })}
                />
              </Field>
            ))}
          </div>
          {info?.documentation_url && (
            <p className="border-t pt-3 text-xs text-muted-foreground">
              Dúvidas sobre as credenciais? Veja a{" "}
              <a
                href={info.documentation_url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-foreground underline underline-offset-2"
              >
                documentação da API
                <ExternalLink className="ml-0.5 inline h-3 w-3 align-[-1px]" />
              </a>
              .
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={save.isPending || !filled}>
              {save.isPending && <Loader2 className="animate-spin" />}
              Conectar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

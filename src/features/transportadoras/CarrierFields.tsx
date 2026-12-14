import type { ChangeEvent } from "react";
import { Input } from "@/components/ui/input";
import { Field } from "@/shared/components/molecules/Field";
import type { CarrierForm } from "./types";

/** Campos do cadastro, comuns a "Nova" e "Editar". */
export function CarrierFields({
  form,
  setForm,
  errors = {},
}: {
  form: CarrierForm;
  setForm: (form: CarrierForm) => void;
  errors?: Partial<Record<keyof CarrierForm, string>>;
}) {
  const field = (key: keyof CarrierForm) => ({
    value: form[key],
    onChange: (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }),
  });

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome fantasia" required error={errors.name}>
          <Input {...field("name")} autoComplete="off" />
        </Field>
        <Field label="Razão social">
          <Input {...field("legal_name")} autoComplete="off" />
        </Field>
      </div>
      <div className="grid grid-cols-[1fr_5rem] gap-4">
        <Field label="Cidade da matriz">
          <Input {...field("origin_city")} />
        </Field>
        <Field label="UF">
          <Input {...field("origin_state")} maxLength={2} className="uppercase" />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Contato">
          <Input {...field("contact_name")} />
        </Field>
        <Field label="Telefone">
          <Input {...field("contact_phone")} type="tel" />
        </Field>
        <Field label="E-mail">
          <Input {...field("contact_email")} type="email" />
        </Field>
      </div>
    </div>
  );
}

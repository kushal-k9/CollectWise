import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";

import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";

import { loginSchema, type LoginValues } from "./schemas";

// Shown only on deployments that seed the demo organization (see backend/scripts/seed_demo.py).
const DEMO_LOGIN_ENABLED = import.meta.env.VITE_DEMO_LOGIN === "true";
const DEMO_CREDENTIALS: LoginValues = { email: "demo@collectwise.app", password: "collectwise-demo" };

export function LoginPage() {
  const { login } = useAuth();
  const [submitError, setSubmitError] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null);
    try {
      await login(values);
    } catch (error) {
      setSubmitError(error);
    }
  });

  return (
    <>
      <h1 className="text-base font-semibold text-zinc-900">Sign in</h1>
      <p className="mt-1 text-[13px] text-zinc-600">Use your work email and password.</p>

      <form onSubmit={onSubmit} noValidate className="mt-5 flex flex-col gap-4">
        <FormError error={submitError} />
        <FormField label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register("email")} />
        </FormField>
        <FormField label="Password" htmlFor="password" error={errors.password?.message}>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={!!errors.password}
            {...register("password")}
          />
        </FormField>
        <Button type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      {DEMO_LOGIN_ENABLED && (
        <div className="mt-5 rounded-md border border-zinc-200 bg-zinc-50 p-3 text-[13px] text-zinc-600">
          <p className="font-medium text-zinc-900">Demo account</p>
          <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            <dt>Email</dt>
            <dd className="font-mono text-zinc-900">{DEMO_CREDENTIALS.email}</dd>
            <dt>Password</dt>
            <dd className="font-mono text-zinc-900">{DEMO_CREDENTIALS.password}</dd>
          </dl>
          <Button className="mt-3 w-full" disabled={isSubmitting} onClick={() => reset(DEMO_CREDENTIALS)}>
            Fill in demo details
          </Button>
        </div>
      )}

      <p className="mt-5 text-[13px] text-zinc-600">
        New to CollectWise?{" "}
        <Link to="/register" className="font-medium text-zinc-900 underline underline-offset-2">
          Create an organization
        </Link>
      </p>
    </>
  );
}

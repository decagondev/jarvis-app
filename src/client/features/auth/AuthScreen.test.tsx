// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fakeAuthService, renderWithProviders } from "../../test-utils/render";
import { AuthScreen } from "./AuthScreen";

afterEach(cleanup);

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("AuthScreen (S04)", () => {
  it("shows inline errors linked to the fields and does not call the server for invalid input", async () => {
    const auth = fakeAuthService();
    renderWithProviders(<AuthScreen />, auth);
    type("Email", "not-an-email");
    submit("Sign in");
    expect(await screen.findByText("Enter a valid email address")).toBeTruthy();
    expect(screen.getByText("Enter your password")).toBeTruthy();
    const email = screen.getByLabelText("Email");
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(email.getAttribute("aria-describedby")).toContain(screen.getByText("Enter a valid email address").id);
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  it("signs in with the entered email and password", async () => {
    const auth = fakeAuthService();
    renderWithProviders(<AuthScreen />, auth);
    type("Email", "ada@example.com");
    type("Password", "correct-horse-battery");
    submit("Sign in");
    await waitFor(() =>
      expect(auth.signIn).toHaveBeenCalledWith({ email: "ada@example.com", password: "correct-horse-battery" }),
    );
  });

  it("creates an account, enforcing the password length", async () => {
    const auth = fakeAuthService();
    renderWithProviders(<AuthScreen />, auth);
    fireEvent.click(await screen.findByRole("button", { name: "Create an account" }));
    type("Name", "Ada");
    type("Email", "ada@example.com");
    type("Password", "short");
    submit("Create account");
    expect(await screen.findByText("Use at least 10 characters")).toBeTruthy();
    expect(auth.signUp).not.toHaveBeenCalled();
    type("Password", "correct-horse-battery");
    submit("Create account");
    await waitFor(() =>
      expect(auth.signUp).toHaveBeenCalledWith({
        name: "Ada",
        email: "ada@example.com",
        password: "correct-horse-battery",
      }),
    );
  });

  it("announces a server error, such as a wrong password", async () => {
    const auth = fakeAuthService();
    auth.signIn.mockResolvedValueOnce({ error: "That email and password don't match an account." });
    renderWithProviders(<AuthScreen />, auth);
    type("Email", "ada@example.com");
    type("Password", "wrong-password-123");
    submit("Sign in");
    expect((await screen.findByRole("alert")).textContent).toBe("That email and password don't match an account.");
  });

  it("hides account creation when sign-up is closed", async () => {
    renderWithProviders(<AuthScreen />, fakeAuthService({ signupOpen: false }));
    expect(await screen.findByText("Sign-up is closed on this Jarvis.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create an account" })).toBeNull();
  });
});

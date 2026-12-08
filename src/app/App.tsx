import { RouterProvider } from "react-router/dom";
import { CurrentUserProvider } from "./CurrentUser";
import { router } from "./router";

export function App() {
  return (
    <CurrentUserProvider>
      <RouterProvider router={router} />
    </CurrentUserProvider>
  );
}

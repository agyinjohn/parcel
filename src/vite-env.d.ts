/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
    readonly VITE_API_BASE_URL: string;
    readonly VITE_GOOGLE_MAPS_API_KEY: string;
    readonly VITE_PAYSTACK_PUBLIC_KEY: string;
    readonly VITE_USE_MOCK_API?: string;
    readonly VITE_CONTACT_CENTRE?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}

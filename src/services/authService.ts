import axios, { AxiosInstance } from 'axios';
import { API_ENDPOINTS } from '../config/api';

/** Fired when someone signs in or out, so per-user data (e.g. the station list) reloads. */
export const AUTH_CHANGED_EVENT = "pf-auth-changed";
const announceAuthChange = () => { try { window.dispatchEvent(new Event(AUTH_CHANGED_EVENT)); } catch { /* not in a browser */ } };

const API_BASE_URL = API_ENDPOINTS.USER;

interface LoginCredentials {
    email?: string;
    phoneNumber?: string;
    password: string;
}

// Updated to match actual API response
interface AuthResponse {
    name: string;
    phoneNumber: string;
    role: string;
    /** Extra roles for people who hold more than one (Ticketing Hub). Not sent by older backends. */
    roles?: string[];
    token: string;
    userId: string;
    stationId?: string;
    email?: string;
    /** What the company uses: "PARCEL", "STORAGE" or both (Storage Hub spec, section 2). */
    products?: string[];
    /** The modules this person may open (src/utils/modules.ts). */
    modules?: string[];
    office?: {
        id: string;
        name: string;
        code: string;
        address?: string;
        phoneNumber?: string | null;
        manager?: any | null;
        location?: {
            id: string;
            name: string;
            region: string;
            country: string;
            createdAt?: number;
            updatedAt?: number;
        };
        createdAt?: number;
        updatedAt?: number;
    };
}

interface ApiResponse {
    success?: boolean;
    message?: string;
    data?: AuthResponse;
}

class AuthService {
    private apiClient: AxiosInstance;
    private tokenKey = 'auth_token';
    private refreshTokenKey = 'refresh_token';
    private userKey = 'user_data';

    constructor() {
        this.apiClient = axios.create({
            baseURL: API_BASE_URL,
            headers: {
                'Content-Type': 'application/json',
                'ngrok-skip-browser-warning': 'true',
            },
        });

        // Add request interceptor to include token
        this.apiClient.interceptors.request.use(
            (config) => {
                const token = this.getToken();
                if (token) {
                    config.headers.Authorization = `Bearer ${token}`;
                }
                return config;
            },
            (error) => Promise.reject(error)
        );

        // Add response interceptor to handle token refresh
        this.apiClient.interceptors.response.use(
            (response) => response,
            async (error) => {
                const originalRequest = error.config;

                // If we're using a demo token, don't try to refresh or force logout.
                // This allows front-end demo users (e.g. call center) to stay logged in
                // even though the backend rejects the token.
                const currentToken = this.getToken();
                if (currentToken && currentToken.startsWith("demo-")) {
                    return Promise.reject(error);
                }

                if (error.response?.status === 401 && !originalRequest._retry) {
                    originalRequest._retry = true;

                    try {
                        const refreshToken = this.getRefreshToken();
                        if (refreshToken) {
                            const response = await axios.post(`${API_BASE_URL}/auth/refresh-token`, {
                                refreshToken,
                            });

                            const { token } = response.data;
                            this.setToken(token);

                            originalRequest.headers.Authorization = `Bearer ${token}`;
                            return this.apiClient(originalRequest);
                        }
                    } catch (refreshError) {
                        // Refresh failed, logout user
                        this.logout();
                        window.location.href = '/login';
                    }
                }

                return Promise.reject(error);
            }
        );
    }

    /**
     * Login with email and password
     */
    async loginWithEmail(email: string, password: string): Promise<{ success: boolean; message: string; data?: any }> {
        try {
            const response = await this.apiClient.post<AuthResponse>('/login', {
                email: email.toLowerCase().trim(),
                password,
            });

            if (response.data) {
                const userData = response.data;
                this.setToken(userData.token);

                // Store user data in the expected format, including office information
                this.setUser({
                    id: userData.userId,
                    name: userData.name,
                    email: userData.email || email,
                    phoneNumber: userData.phoneNumber,
                    role: userData.role,
                    roles: userData.roles ?? [],
                    stationId: userData.stationId,
                    office: userData.office, // Store full office object
                    products: userData.products,
                    modules: userData.modules,
                });

                return {
                    success: true,
                    message: 'Login successful',
                    data: {
                        token: userData.token,
                        user: {
                            id: userData.userId,
                            name: userData.name,
                            email: userData.email || email,
                            phoneNumber: userData.phoneNumber,
                            role: userData.role,
                            roles: userData.roles ?? [],
                            stationId: userData.stationId,
                            office: userData.office,
                            products: userData.products,
                    modules: userData.modules,
                        }
                    }
                };
            }

            return {
                success: false,
                message: 'Login failed. Please try again.',
            };
        } catch (error: any) {
            console.error('Login error:', error);
            return {
                success: false,
                message: error.response?.data?.message || 'Login failed. Please check your credentials and try again.',
            };
        }
    }

    /**
     * Login with phone number and password
     */
    async loginWithPhone(phoneNumber: string, password: string): Promise<{ success: boolean; message: string; data?: any; status?: number; code?: string }> {
        try {
            const response = await this.apiClient.post<AuthResponse>('/login', {
                phoneNumber: phoneNumber.trim(),
                password,
            });

            if (response.data) {
                const userData = response.data;
                this.setToken(userData.token);
                // Store user data in the expected format, including office information
                this.setUser({
                    id: userData.userId,
                    name: userData.name,
                    email: userData.email || '',
                    phoneNumber: userData.phoneNumber,
                    role: userData.role,
                    roles: userData.roles ?? [],
                    stationId: userData.stationId,
                    office: userData.office, // Store full office object
                    products: userData.products,
                    modules: userData.modules,
                });

                return {
                    success: true,
                    message: 'Login successful',
                    data: {
                        token: userData.token,
                        user: {
                            id: userData.userId,
                            name: userData.name,
                            email: userData.email || '',
                            phoneNumber: userData.phoneNumber,
                            role: userData.role,
                            roles: userData.roles ?? [],
                            stationId: userData.stationId,
                            office: userData.office,
                            products: userData.products,
                    modules: userData.modules,
                        }
                    }
                };
            }

            return {
                success: false,
                message: 'Login failed. Please try again.',
            };
        } catch (error: any) {
            console.error('Phone login error:', error);
            return {
                success: false,
                message: error.response?.data?.message || 'Login failed. Please check your credentials and try again.',
                status: error.response?.status,
                code: error.response?.data?.code ?? error.response?.data?.errorCode,
            };
        }
    }

    /**
     * Logout user
     */
    logout(): void {
        const wasSignedIn = !!localStorage.getItem(this.tokenKey);
        localStorage.removeItem(this.tokenKey);
        localStorage.removeItem(this.refreshTokenKey);
        localStorage.removeItem(this.userKey);
        
        // Clear cached stations/locations on logout
        localStorage.removeItem('cached_locations');
        localStorage.removeItem('cached_stations');
        localStorage.removeItem('cached_locations_timestamp');
        if (wasSignedIn) announceAuthChange();
    }

    /**
     * Get stored token
     */
    getToken(): string | null {
        return localStorage.getItem(this.tokenKey);
    }

    /**
     * Get refresh token
     */
    getRefreshToken(): string | null {
        return localStorage.getItem(this.refreshTokenKey);
    }

    /**
     * Set token
     */
    private setToken(token: string): void {
        localStorage.setItem(this.tokenKey, token);
    }

    /**
     * Set refresh token
     */
    private setRefreshToken(refreshToken: string): void {
        localStorage.setItem(this.refreshTokenKey, refreshToken);
    }

    /**
     * Get stored user
     */
    getUser(): any {
        const userStr = localStorage.getItem(this.userKey);
        return userStr ? JSON.parse(userStr) : null;
    }

    /**
     * Set user
     */
    private setUser(user: any): void {
        const before = this.getUser()?.id;
        localStorage.setItem(this.userKey, JSON.stringify(user));
        // A different person signed in: screens that load per-user data (stations, …) start again.
        if (user?.id !== before) announceAuthChange();
    }

    /**
     * Update the stored copy of the user's own station (from login) after a save, e.g. the pickup
     * charge, so screens that fall back to it show the new values. Tells listeners it changed.
     */
    updateStoredOffice(patch: Record<string, unknown>): void {
        const user = this.getUser();
        if (!user?.office) return;
        this.setUser({ ...user, office: { ...user.office, ...patch } });
        window.dispatchEvent(new Event("pf-office-updated"));
    }

    /**
     * Check if user is authenticated
     */
    isAuthenticated(): boolean {
        return !!this.getToken();
    }

    /**
     * Get authentication header
     */
    getAuthHeader(): { Authorization: string } | {} {
        const token = this.getToken();
        return token ? { Authorization: `Bearer ${token}` } : {};
    }

    /**
     * Check if user is admin
     */
    isAdmin(): boolean {
        const user = this.getUser();
        return user?.role?.toUpperCase() === 'ADMIN';
    }

    /**
     * Get user ID
     */
    getUserId(): string | null {
        const user = this.getUser();
        return user?.id || null;
    }

    /**
     * Request password reset - sends OTP to user's phone
     */
    async requestPasswordReset(phoneNumber: string): Promise<{ success: boolean; message: string; data?: { verificationId?: string } }> {
        try {
            const response = await this.apiClient.post<{ message: string; id?: string }>('/request-password-reset', {
                phoneNumber: phoneNumber.trim(),
            });

            return {
                success: true,
                message: response.data.message || 'OTP sent successfully to your phone',
                data: {
                    verificationId: response.data.id,
                },
            };
        } catch (error: any) {
            console.error('Request password reset error:', error);
            return {
                success: false,
                message: error.response?.data?.message || 'Failed to send OTP. Please check your phone number and try again.',
            };
        }
    }

    /**
     * Reset password using verification ID, verification code (OTP) and new password
     */
    async resetPassword(verificationId: string, verificationCode: string, newPassword: string): Promise<{ success: boolean; message: string }> {
        try {
            const response = await this.apiClient.post<{ message: string }>('/reset-password', {
                newPassword: newPassword.trim(),
                verificationId: verificationId.trim(),
                verificationCode: verificationCode.trim(),
            });

            return {
                success: true,
                message: response.data.message || 'Password reset successfully',
            };
        } catch (error: any) {
            console.error('Reset password error:', error);
            return {
                success: false,
                message: error.response?.data?.message || 'Failed to reset password. Please check your OTP and try again.',
            };
        }
    }

    /**
     * Demo login helper - used to log in without hitting the backend.
     * This is ONLY for local testing (e.g. call center demo accounts).
     */
    async loginAsDemoCaller(): Promise<{ success: boolean; message: string; data?: any }> {
        // Minimal fake user data – adjust as needed for testing
        const demoUser: AuthResponse = {
            name: "Demo Call Center Agent",
            phoneNumber: "+233550000000",
            role: "CALLER",
            token: "demo-token-caller",
            userId: "demo-caller-1",
            stationId: undefined,
            email: "demo.caller@parcel.local",
            office: undefined as any,
        };

        // Store token and user using the same helpers as real login
        this.setToken(demoUser.token);
        this.setUser({
            id: demoUser.userId,
            name: demoUser.name,
            email: demoUser.email,
            phoneNumber: demoUser.phoneNumber,
            role: demoUser.role,
            stationId: demoUser.stationId,
            office: demoUser.office,
        });

        return {
            success: true,
            message: "Demo call center login successful",
            data: {
                token: demoUser.token,
                user: {
                    id: demoUser.userId,
                    name: demoUser.name,
                    email: demoUser.email,
                    phoneNumber: demoUser.phoneNumber,
                    role: demoUser.role,
                    stationId: demoUser.stationId,
                    office: demoUser.office,
                },
            },
        };
    }
}

export default new AuthService();

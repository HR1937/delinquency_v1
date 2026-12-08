export const API_BASE = (import.meta.env?.VITE_API_BASE_URL || (import.meta.env?.PROD ? 'https://unethereally-plethoric-natalee.ngrok-free.dev' : '')).replace(/\/$/,'');
export function apiHeaders():Record<string,string>{return API_BASE?{'ngrok-skip-browser-warning':'true'}:{};}

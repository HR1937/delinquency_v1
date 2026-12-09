export function remoteConsoleOrigins(extra=process.env.CORS_ALLOWED_ORIGINS||''):string[]{
 const origins=['https://delinquency-frontend.vercel.app','https://deliquency.vercel.app'];
 for(const value of extra.split(',').map(v=>v.trim()).filter(Boolean)){
  const url=new URL(value);
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('CORS_ALLOWED_ORIGINS must contain comma-separated HTTP(S) origins, without paths or credentials.');
  origins.push(url.origin);
 }
 return [...new Set(origins)];
}

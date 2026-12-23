// Shared by the publisher and the read-only verifier of the exact deployed HTML.
export function publicEntry(html,version){
  html=html.replace(/<link rel="stylesheet" href="[^"]+">/g,'').replace('</head>','<link rel="stylesheet" href="./release/health.css?v='+version+'" media="print" onload="this.media=\'all\'"></head>');
  html=html.replace(/<script type="module" src="[^"]+"><\/script>/g,'').replace('</body>','<script type="module" src="./release/week.js?v='+version+'"></script><script type="module" src="./release/health.js?v='+version+'"></script></body>');
  html=html.replace('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js','./release/supabase.js?v=2.120.0');
  const hints='<link rel="preconnect" href="https://plztdqyuqcjohiimudnr.supabase.co" crossorigin><link rel="modulepreload" href="./release/week.js?v='+version+'"><link rel="modulepreload" href="./src/core.js?v='+version+'"><link rel="modulepreload" href="./release/health.js?v='+version+'"><link rel="preload" as="script" href="./release/supabase.js?v=2.120.0">';
  html=html.replace('</title>','</title>'+hints);
  return html;
}

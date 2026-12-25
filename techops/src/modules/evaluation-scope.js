// Apply a fixed namespace to application-owned SQL only. All request values stay bound.
export function evaluationScope(request, env, user) {
  const home = user.part === 'Module' || user.part === 'MDL' ? 'mdl' : user.part === 'SSD' ? 'ssd' : 'legacy';
  const selected = user.role === 'admin' ? request.headers.get('X-Eval-Part') || home : home;
  if (!['mdl','ssd','legacy'].includes(selected)) throw Error('Invalid department');
  if (selected === 'legacy') return {...env,evalScope:selected};
  return {...env,evalScope:selected, DB:{...env.DB,
    prepare(sql) { return env.DB.prepare(sql.replace(/\bqeval_/g, selected+'_qeval_')); }
  }};
}

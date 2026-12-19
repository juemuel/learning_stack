/** Reversible syntax encoding for opaque tags, not translation or registry resolution. */
export function encodeKnowledgePointTag(value: unknown, path: string): string {
 if(typeof value!=='string'||!value.trim()||value.length>128)throw new Error(`${path}: invalid knowledge-point tag`);
 if(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value))return value;
 const bytes=Buffer.from(value,'utf8');
 if(bytes.toString('utf8')!==value)throw new Error(`${path}: invalid Unicode knowledge-point tag`);
 const encoded='kp-utf8-'+bytes.toString('hex');
 if(encoded.length>128)throw new Error(`${path}: encoded knowledge-point tag exceeds 128 characters`);
 return encoded;
}

export async function appendProgramEvent(tx, { tenant, id, device, subject, operation, version, data }) {
  const [event] = await tx`
    INSERT INTO housemix_program_events
      (tenant_id, sequence, program_id, device_id, operator_subject, operation_id, version, data)
    SELECT ${tenant}, coalesce(max(sequence), 0) + 1, ${id}, ${device},
      ${subject}, ${operation}, ${version}, ${tx.json(data)}
    FROM housemix_program_events WHERE tenant_id = ${tenant}
    RETURNING id, sequence::text, version
  `;
  return event;
}

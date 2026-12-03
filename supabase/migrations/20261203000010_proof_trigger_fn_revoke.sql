-- Trigger function only; signed-in users must not call it through /rest/v1/rpc.
revoke execute on function create_proof_for_media() from authenticated;

local cfg = {}

cfg.quick_select_patterns = {
  -- Match `i-0c6ea5111122bdacf`, an AWS EC2 machine ID
  "(i-[a-f0-9]{8}(?:[a-f0-9]{9})?)",
}

return cfg

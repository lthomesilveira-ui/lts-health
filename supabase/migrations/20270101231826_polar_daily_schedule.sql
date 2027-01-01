-- Off-cycle from the independent hourly job at :17. The daily function
-- reuses the existing OAuth refresh lease and checks its own one-use ticket.
select cron.schedule('lts-health-polar-daily','23,53 * * * *',
 $job$select health_internal.enqueue_polar_daily();$job$);
